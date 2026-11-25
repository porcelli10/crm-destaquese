import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import {
  DesfazerFechamentoService,
  FecharComissoesService,
  ListarComissoesService,
  SalvarConfiguracaoDaEmpresaService,
  configuracaoDaEmpresa
} from "../services/ServiceOrderServices/ComissaoDoTecnicoService";
import { montarPdfDasComissoes } from "../services/ServiceOrderServices/PdfDasComissoesService";

/*
 * Comissão dos técnicos: só ADMIN, inclusive para ler. São os valores que a
 * loja paga a cada pessoa — informação de gestão, a régua do Dashboard e das
 * Metas.
 */
const exigirAdmin = (profile: string) => {
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

export const settings = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req.user.profile);
  return res.json(await configuracaoDaEmpresa(req.user.companyId));
};

export const saveSettings = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req.user.profile);
  const dados = await SalvarConfiguracaoDaEmpresaService(req.user.companyId, req.body || {});
  return res.json(dados);
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req.user.profile);
  const { de, ate } = req.query;
  return res.json(await ListarComissoesService(req.user.companyId, de, ate));
};

export const close = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req.user.profile);
  const { companyId, id } = req.user;
  const { de, ate, userIds } = req.body || {};
  const quem = await User.findOne({ where: { id, companyId }, attributes: ["id", "name"] });
  const criados = await FecharComissoesService(
    companyId,
    de,
    ate,
    { id: Number(id), name: quem?.name || "" },
    userIds
  );
  return res.json({ fechamentos: criados });
};

export const undoClosing = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req.user.profile);
  await DesfazerFechamentoService(req.user.companyId, Number(req.params.closingId));
  return res.json({ ok: true });
};

export const pdf = async (req: Request, res: Response): Promise<void> => {
  exigirAdmin(req.user.profile);
  const { de, ate } = req.query;
  // Valida e consulta ANTES de escrever cabeçalho: com o corpo em trânsito
  // não há como devolver um erro que o navegador entenda.
  const { doc, nomeDoArquivo } = await montarPdfDasComissoes(req.user.companyId, de, ate);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeDoArquivo}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  doc.pipe(res);
};
