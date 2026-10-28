import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import { getIO } from "../libs/socket";
import {
  agendarPelaApi,
  cancelarPelaApi
} from "../services/ScheduleServices/AgendarPelaApiService";

/**
 * A API externa de Agendamentos (2026-10-28) — quem chama é o agente de IA.
 *
 *   POST   /api/schedules  { telefone, texto, enviarEm }   → agenda
 *   DELETE /api/schedules?telefone=5561...                → cancela os pendentes da API
 *
 * `tokenAuth`: a empresa sai do token, nunca do corpo. Lembre que ele
 * substitui `req.params` por `{ whatsappId }`.
 *
 * Erro de negócio volta 200 com `{ ok: false, motivo, mensagem }` — o mesmo
 * contrato do `/api/os`: quem chama é uma ferramenta no meio do turno, e a
 * frase já vem pronta para ela.
 */
const empresaDoToken = async (req: Request): Promise<number> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId);
  if (!conexao) throw new AppError("ERR_NO_WAPP_FOUND", 404);
  return conexao.companyId;
};

export const agendarViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = await empresaDoToken(req);
  const { telefone, texto, enviarEm } = (req.body || {}) as {
    telefone?: string;
    texto?: string;
    enviarEm?: string;
  };

  const r = await agendarPelaApi({
    companyId,
    telefone: String(telefone || ""),
    texto: String(texto || ""),
    enviarEm: String(enviarEm || "")
  });

  // A tela Agendamentos escuta o mesmo evento da criação manual.
  if (r.ok && !r.jaExistia) {
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit("schedule", { action: "create", schedule: { id: r.id } });
  }

  return res.json(r);
};

export const cancelarViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = await empresaDoToken(req);
  const telefone = String((req.query as { telefone?: string }).telefone || "");

  return res.json(await cancelarPelaApi({ companyId, telefone }));
};
