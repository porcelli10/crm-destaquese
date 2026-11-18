import { Request, Response } from "express";

import {
  apagarResumo,
  editarResumo,
  gerarResumo,
  listarResumos,
  regravarResumo
} from "../services/ContactSummaryServices/ResumoDaConversaService";

/** GET /contacts/:contactId/summaries — histórico (mais recente primeiro). */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const dados = await listarResumos(Number(req.params.contactId), companyId);
  return res.json(dados);
};

/** POST /contacts/:contactId/summaries { modo: "novo" | "atualizar", ticketId? } */
export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  const modo = req.body?.modo === "atualizar" ? "atualizar" : "novo";
  const dados = await gerarResumo({
    contactId: Number(req.params.contactId),
    companyId,
    userId: Number(id),
    modo,
    ticketId: req.body?.ticketId ? Number(req.body.ticketId) : null
  });
  return res.status(201).json(dados);
};

/** POST /contact-summaries/:id/regravar */
export const regravar = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  const dados = await regravarResumo({
    id: Number(req.params.id),
    companyId,
    userId: Number(id)
  });
  return res.json(dados);
};

/** PUT /contact-summaries/:id { summary } — correção à mão. */
export const update = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  const resumo = await editarResumo({
    id: Number(req.params.id),
    companyId,
    userId: Number(id),
    summary: req.body?.summary
  });
  return res.json(resumo);
};

/** DELETE /contact-summaries/:id */
export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id, profile } = req.user;
  await apagarResumo({ id: Number(req.params.id), companyId, userId: Number(id), profile });
  return res.status(204).send();
};
