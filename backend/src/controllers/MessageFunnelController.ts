import { Request, Response } from "express";

import AppError from "../errors/AppError";
import ApagarFunilService from "../services/MessageFunnelServices/ApagarFunilService";
import ListarExecucoesService from "../services/MessageFunnelServices/ListarExecucoesService";
import ListarFunisService from "../services/MessageFunnelServices/ListarFunisService";
import SalvarFunilService from "../services/MessageFunnelServices/SalvarFunilService";

/**
 * Funis de mensagem.
 *
 * **Admin**, a mesma régua das automações do Kanban: um funil manda mensagem
 * para o cliente da loja e gasta dinheiro dela (SMS e conversa iniciada pela
 * empresa na Meta são cobrados). Não é configuração de atendente.
 */
const exigirAdmin = (req: Request): number => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return req.user.companyId;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { all } = req.query as { all?: string };

  const funis = await ListarFunisService({
    companyId,
    all: all === "true"
  });

  return res.json({ funnels: funis });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { name, description, active, stopOnReply, steps } = req.body as any;

  const funil = await SalvarFunilService({
    companyId,
    name,
    description,
    active,
    stopOnReply,
    passos: steps || []
  });

  return res.status(201).json(funil);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { funnelId } = req.params;
  const { name, description, active, stopOnReply, steps } = req.body as any;

  const funil = await SalvarFunilService({
    companyId,
    funnelId,
    name,
    description,
    active,
    stopOnReply,
    passos: steps || []
  });

  return res.json(funil);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { funnelId } = req.params;

  await ApagarFunilService(funnelId, companyId);

  return res.json({ message: "Funil removido." });
};

export const runs = async (req: Request, res: Response): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { funnelId, status, pageNumber } = req.query as {
    funnelId?: string;
    status?: string;
    pageNumber?: string;
  };

  const resultado = await ListarExecucoesService({
    companyId,
    funnelId,
    status,
    pageNumber: Number(pageNumber) || 1
  });

  return res.json(resultado);
};
