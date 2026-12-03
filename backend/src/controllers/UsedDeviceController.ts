import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Company from "../models/Company";
import {
  adicionarCusto,
  atualizarAparelho,
  cancelarCompra,
  carregarAparelho,
  comprarAparelho,
  desfazerVenda,
  lerConfiguracao,
  listarAparelhos,
  removerCusto,
  salvarConfiguracao,
  serializar,
  venderAparelho
} from "../services/UsedDeviceServices/UsedDeviceService";
import {
  Loja,
  termoDeCompra,
  termoDeVenda
} from "../services/UsedDeviceServices/TermosDoAparelhoPdf";
import { nomeDaLojaParaAssinatura } from "../services/ServiceOrderServices/GenerateServiceOrderPdfService";
import {
  resolveServiceOrderColor,
  resolveServiceOrderLogoPath
} from "../services/ServiceOrderServices/ServiceOrderLogoService";
import { numeroDoAparelho } from "../helpers/aparelhoUsado";
import {
  adicionarFotos,
  caminhosDasFotos,
  removerFoto
} from "../services/UsedDeviceServices/FotosDoAparelhoService";
import { getIO } from "../libs/socket";

/*
 * Aparelhos usados. Qualquer usuário da empresa compra, aplica peça e vende;
 * desfazer venda, cancelar compra e corrigir o valor pago são de admin. O
 * CUSTO só sai pela API para admin (ver `serializar`).
 */

const ehAdmin = (req: Request) => req.user.profile === "admin";

const exigirAdmin = (req: Request) => {
  if (!ehAdmin(req)) throw new AppError("ERR_NO_PERMISSION", 403);
};

/**
 * Só o id vai pelo socket: o custo não pode chegar ao navegador de quem não é
 * admin. Quem está com a tela aberta recarrega pela API, que decide o que sai.
 */
const avisar = (companyId: number, id: number) => {
  try {
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit(`company-${companyId}-usedDevice`, { action: "update", id });
  } catch (err) {
    // Sem socket (script/teste): quem estiver com a tela aberta vê no F5.
  }
};

const responder = (req: Request, res: Response, aparelho: any) => {
  avisar(req.user.companyId, aparelho.id);
  return res.json(serializar(aparelho, ehAdmin(req)));
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { status, condicao, searchParam, pageNumber } = req.query as any;
  return res.json(
    await listarAparelhos({
      companyId: req.user.companyId,
      admin: ehAdmin(req),
      status,
      condicao,
      searchParam,
      pageNumber
    })
  );
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await carregarAparelho(req.params.id, req.user.companyId);
  return res.json(serializar(aparelho, ehAdmin(req)));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await comprarAparelho({
    companyId: req.user.companyId,
    userId: Number(req.user.id),
    dados: req.body || {}
  });
  return responder(req, res, aparelho);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await atualizarAparelho(
    req.params.id,
    req.user.companyId,
    req.body || {},
    ehAdmin(req)
  );
  return responder(req, res, aparelho);
};

export const addCost = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await adicionarCusto({
    companyId: req.user.companyId,
    userId: Number(req.user.id),
    deviceId: req.params.id,
    dados: req.body || {}
  });
  return responder(req, res, aparelho);
};

export const removeCost = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await removerCusto(
    req.params.id,
    req.params.costId,
    req.user.companyId,
    Number(req.user.id)
  );
  return responder(req, res, aparelho);
};

export const sell = async (req: Request, res: Response): Promise<Response> => {
  const aparelho = await venderAparelho({
    companyId: req.user.companyId,
    userId: Number(req.user.id),
    deviceId: req.params.id,
    dados: req.body || {}
  });
  return responder(req, res, aparelho);
};

export const undoSale = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const aparelho = await desfazerVenda(req.params.id, req.user.companyId);
  return responder(req, res, aparelho);
};

export const cancel = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const aparelho = await cancelarCompra(
    req.params.id,
    req.user.companyId,
    Number(req.user.id)
  );
  return responder(req, res, aparelho);
};

export const addPhotos = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  await adicionarFotos({
    companyId,
    userId: Number(req.user.id),
    deviceId: req.params.id,
    etapa: req.body?.stage,
    arquivos: (req.files as Express.Multer.File[]) || []
  });
  return responder(req, res, await carregarAparelho(req.params.id, companyId));
};

export const removePhoto = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  await removerFoto(req.params.id, req.params.photoId, companyId, {
    id: Number(req.user.id),
    admin: ehAdmin(req)
  });
  return responder(req, res, await carregarAparelho(req.params.id, companyId));
};

export const getSettings = async (req: Request, res: Response): Promise<Response> =>
  res.json(await lerConfiguracao(req.user.companyId));

export const putSettings = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await salvarConfiguracao(req.user.companyId, req.body || {}));
};

const lojaDaEmpresa = async (companyId: number): Promise<Loja> => {
  const [company, logoPath, cor, config] = await Promise.all([
    Company.findByPk(companyId, { attributes: ["id", "name"] }),
    resolveServiceOrderLogoPath(companyId),
    resolveServiceOrderColor(companyId),
    lerConfiguracao(companyId)
  ]);
  return {
    nome: nomeDaLojaParaAssinatura(company?.name),
    cidade: config.cidade,
    logoPath,
    cor
  };
};

const enviarPdf = (res: Response, buffer: Buffer, nome: string) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.send(buffer);
};

export const purchaseTerm = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const aparelho = await carregarAparelho(req.params.id, companyId);
  // Sem vendedor (todo novo, e o seminovo que entrou sem ele) não há quem
  // assine o termo de aquisição.
  if (aparelho.condition === "novo") {
    throw new AppError("Aparelho novo não tem termo de aquisição.");
  }
  if (!aparelho.sellerName) {
    throw new AppError("Cadastre o vendedor do aparelho para gerar o termo de aquisição.");
  }
  const pdf = await termoDeCompra(
    aparelho,
    await lojaDaEmpresa(companyId),
    caminhosDasFotos(aparelho, "compra")
  );
  return enviarPdf(res, pdf, `termo-aquisicao-${numeroDoAparelho(aparelho.number)}.pdf`);
};

export const saleTerm = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const aparelho = await carregarAparelho(req.params.id, companyId);
  if (aparelho.status !== "vendido") {
    throw new AppError("O termo de venda só existe depois da venda.");
  }
  // Serializado SEM custo (admin = false): é o documento do cliente.
  const publico = serializar(aparelho, false);
  const pdf = await termoDeVenda(
    publico,
    await lojaDaEmpresa(companyId),
    caminhosDasFotos(aparelho, "venda")
  );
  return enviarPdf(res, pdf, `termo-venda-${numeroDoAparelho(aparelho.number)}.pdf`);
};
