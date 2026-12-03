import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import { getIO } from "../libs/socket";
import {
  adicionarAoEstoquePelaTabela,
  serializar
} from "../services/UsedDeviceServices/UsedDeviceService";
import {
  aparelhosParaAgente,
  importarPlanilha,
  lerTabela,
  precoNaTroca,
  precoSugerido,
  salvarConfiguracaoDaTabela,
  salvarTabela
} from "../services/UsedDeviceServices/TabelaDePrecosService";

/*
 * Tabela de preços e de troca dos aparelhos (2026-12-03). Ler e pedir a
 * sugestão é de todos (quem cadastra no balcão precisa); gravar é admin.
 */

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

const verdadeiro = (v: any) => v === true || v === "true" || v === "1";

export const show = async (req: Request, res: Response): Promise<Response> =>
  res.json(await lerTabela(req.user.companyId));

export const saveKind = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(
    await salvarTabela(req.user.companyId, req.params.kind, req.body?.linhas)
  );
};

export const saveSettings = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await salvarConfiguracaoDaTabela(req.user.companyId, req.body || {}));
};

export const importSpreadsheet = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const arquivo = req.file as Express.Multer.File | undefined;
  if (!arquivo) throw new AppError("Nenhum arquivo enviado.");
  return res.json(
    await importarPlanilha(req.user.companyId, arquivo, verdadeiro(req.body?.simular))
  );
};

/** Cria N unidades do modelo da tabela. Qualquer usuário (como comprar). */
export const addToStock = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const criados = await adicionarAoEstoquePelaTabela({
    companyId,
    userId: Number(req.user.id),
    priceId: req.params.id,
    dados: req.body || {}
  });
  try {
    criados.forEach(a =>
      getIO()
        .to(`company-${companyId}-mainchannel`)
        .emit(`company-${companyId}-usedDevice`, { action: "update", id: a.id })
    );
  } catch {
    // Sem socket a gravação vale; quem está com a tela aberta vê no F5.
  }
  const admin = req.user.profile === "admin";
  return res.json({ criados: criados.map(a => serializar(a, admin)) });
};

export const suggestion = async (req: Request, res: Response): Promise<Response> => {
  const { condition, model, capacity, color } = req.query as any;
  if (!model) return res.json({ preco: null, troca: null });
  const { companyId } = req.user;
  return res.json({
    preco: await precoSugerido(companyId, condition, model, capacity, color),
    troca: condition === "novo" ? null : await precoNaTroca(companyId, model, capacity)
  });
};

/**
 * GET /api/aparelhos — para o agente de IA (tokenAuth). A empresa sai da
 * conexão, nunca da query; `tokenAuth` troca `req.params` por `{ whatsappId }`.
 * Query: busca (ex.: "14 pro"), trocaModelo, trocaCapacidade.
 */
export const forAgent = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId, { attributes: ["id", "companyId"] });
  if (!conexao) throw new AppError("Conexão não encontrada.", 404);
  const { busca, trocaModelo, trocaCapacidade } = req.query as any;
  return res.json(
    await aparelhosParaAgente(conexao.companyId, { busca, trocaModelo, trocaCapacidade })
  );
};
