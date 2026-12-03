import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { getIO } from "../libs/socket";
import {
  apagarSituacao,
  atualizarSituacao,
  criarSituacao,
  listarSituacoes
} from "../services/ServiceOrderServices/situacoesDaOs";

/*
 * Situações de O.S. da empresa (2026-12-03). Ler: qualquer usuário (o seletor
 * da O.S. e o quadro precisam). Criar, editar e apagar: admin — elas mudam o
 * quadro de todo mundo.
 */

const soAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

const avisar = (companyId: number) => {
  try {
    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-serviceOrderSituation`, {
      action: "update"
    });
  } catch {
    // sem socket (script), a tela vê no próximo carregamento
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const situacoes = await listarSituacoes(Number(req.user.companyId));
  return res.json(situacoes);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  soAdmin(req);
  const companyId = Number(req.user.companyId);
  const situacao = await criarSituacao(companyId, req.body || {});
  avisar(companyId);
  return res.status(201).json(situacao);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  soAdmin(req);
  const companyId = Number(req.user.companyId);
  const situacao = await atualizarSituacao(companyId, Number(req.params.id), req.body || {});
  avisar(companyId);
  return res.json(situacao);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  soAdmin(req);
  const companyId = Number(req.user.companyId);
  const devolvidas = await apagarSituacao(companyId, Number(req.params.id));
  avisar(companyId);
  return res.json({ ok: true, devolvidas });
};
