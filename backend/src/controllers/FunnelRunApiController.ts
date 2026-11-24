import { Request, Response } from "express";
import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import MessageFunnelRun from "../models/MessageFunnelRun";
import { pararExecucao } from "../services/MessageFunnelServices/DispararPassoDoFunilService";
import { motivoDeParadaDaLigacao } from "../helpers/canalDeLigacao";
import { logger } from "../utils/logger";

/** A empresa vem da CONEXÃO do token (tokenAuth), nunca do corpo. Mesmo molde do TaskApiController. */
const empresaDaConexao = async (req: Request): Promise<number> => {
  const { whatsappId } = req.params as any;
  const whatsapp = await Whatsapp.findByPk(whatsappId, { attributes: ["id", "companyId"] });
  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);
  return whatsapp.companyId;
};

/**
 * POST /api/funnel-runs/resultado-ligacao — o agente devolve o resultado do passo "📞 Ligação (IA)".
 * Corpo: { funnelRunId, stepId?, ticketId?, number?, atendeu, desfecho?, resumo?, horario? }.
 * atendeu = true → para a execução ("ligação: remarcou", …) e os passos seguintes desistem sozinhos.
 * atendeu = false (não atendeu, caixa postal, guarda do agente, falha) → nada muda; o próximo passo sai na hora.
 * Execução que já não está andando (concluída por ser o último passo, parada por resposta) → só registra.
 */
export const resultadoLigacao = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  const corpo = (req.body || {}) as Record<string, unknown>;
  const id = Number(corpo.funnelRunId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("funnelRunId inválido", 400);

  const execucao = await MessageFunnelRun.findOne({ where: { id, companyId } });
  if (!execucao) throw new AppError("execução de funil não encontrada", 404);
  if (corpo.ticketId !== undefined && corpo.ticketId !== null && Number(corpo.ticketId) !== Number(execucao.ticketId)) {
    throw new AppError("o atendimento não é o desta execução", 409);
  }

  const atendeu = corpo.atendeu === true;
  let parou = false;
  if (atendeu && execucao.status === "andando") {
    await pararExecucao(execucao, motivoDeParadaDaLigacao(corpo.desfecho));
    parou = true;
  }
  logger.info(
    `[funil] resultado da ligação na execução ${id} (empresa ${companyId}): ${atendeu ? "atendeu" : "não atendeu"}` +
      ` — ${String(corpo.desfecho ?? "")}${corpo.resumo ? ` · ${String(corpo.resumo).slice(0, 200)}` : ""}` +
      `${parou ? " → execução parada" : ""}`
  );
  return res.json({ ok: true, parou, status: parou ? "parado" : execucao.status });
};
