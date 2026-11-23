import { Op } from "sequelize";

import Message from "../../models/Message";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import TicketTag from "../../models/TicketTag";
import automacaoAdiadaQueue from "../../libs/automacaoAdiadaQueue";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { logger } from "../../utils/logger";

/**
 * Gatilho de automação de coluna: o funil de mensagem CONCLUIU todos os passos
 * e o lead NUNCA respondeu.
 */
export const EVENTO_FUNIL_SEM_RESPOSTA = "funnel_completed_no_reply";

/** Nome do job na fila de automações adiadas. */
export const JOB_FUNIL_CONCLUIDO = "FunilConcluidoSemResposta";

/**
 * A carência depois do ÚLTIMO passo (23/11/2026, Fabio: "sair 4h depois do
 * último passo").
 *
 * O funil é dado como concluído no instante em que o último passo SAI. Sem
 * carência, o cliente recebia "esta é a nossa última mensagem… podemos
 * encerrar?" e, no mesmo segundo, o card já estava em Perdido, sem ele ter
 * tido tempo de responder. Quem respondesse depois seguia atendido pela IA,
 * mas com o card contado como perdido.
 */
export const CARENCIA_MS = 4 * 60 * 60 * 1000;

/**
 * Chamado quando a execução vira `concluido`: AGENDA a conferência para daqui a
 * `CARENCIA_MS`. Quem decide se a automação roda é `conferirFunilConcluido`,
 * na hora em que o job sai da fila.
 *
 * `jobId` fixo por execução: chamar duas vezes não agenda duas conferências.
 *
 * NUNCA lança: roda dentro do disparo do passo do funil, best-effort.
 */
const DispararAutomacaoDeFunilConcluidoService = async (
  execucao: MessageFunnelRun
): Promise<void> => {
  try {
    /*
     * O funil disparado na raia "Em aberto" não tem coluna de origem: a raia
     * não é etiqueta, e o RunEnterAutomationsService precisaria do pipelineId
     * (que a execução não guarda) para achar as automações dela. Fica de fora.
     */
    if (!execucao.tagId) return;

    await automacaoAdiadaQueue.add(
      JOB_FUNIL_CONCLUIDO,
      { execucaoId: execucao.id },
      {
        delay: CARENCIA_MS,
        jobId: `funil-concluido-${execucao.id}`,
        removeOnComplete: true,
        removeOnFail: true
      }
    );
    logger.info(
      `[funil] execução ${execucao.id} concluída: "funil concluído sem resposta" confere em ${CARENCIA_MS / 3600000}h`
    );
  } catch (err: any) {
    logger.error(
      `[funil] não consegui agendar "funil concluído sem resposta" da execução ${execucao?.id}: ${
        err?.message || err
      }`
    );
  }
};

/**
 * A conferência, passada a carência. Tudo é RELIDO, porque em 4 horas muita
 * coisa muda:
 *  - a execução sumiu ou deixou de estar `concluido` → nada;
 *  - o card SAIU da coluna (alguém o moveu) → nada: a automação é da coluna, e
 *    mover para Perdido um card que já foi para "Fechado" desfaria a venda;
 *  - o cliente mandou QUALQUER mensagem desde o início do funil, inclusive
 *    nestas 4 horas → nada.
 *
 * "Nunca respondeu" é literal (mensagem do cliente depois do início). NÃO é
 * redundância com o `stopOnReply`: com ele desligado, ou com a resposta
 * seguida de fala da loja (ou um "ok, obrigada", que desde 18/11 não para o
 * funil), a execução conclui mesmo com o lead tendo respondido.
 *
 * NUNCA lança.
 */
export const conferirFunilConcluido = async (dados: {
  execucaoId: number;
}): Promise<void> => {
  try {
    const execucao = await MessageFunnelRun.findByPk(dados?.execucaoId);
    if (!execucao || execucao.status !== "concluido" || !execucao.tagId) return;

    const naColuna = await TicketTag.findOne({
      where: { ticketId: execucao.ticketId, tagId: execucao.tagId },
      attributes: ["ticketId"]
    });
    if (!naColuna) {
      logger.info(`[funil] execução ${execucao.id}: o card saiu da coluna nas 4h, automação não roda`);
      return;
    }

    // Sem filtro de `isDeleted` de propósito: mensagem apagada ainda é o cliente tendo falado.
    const respondeu = await Message.findOne({
      where: {
        ticketId: execucao.ticketId,
        fromMe: false,
        createdAt: { [Op.gt]: execucao.startedAt }
      },
      attributes: ["id"]
    });
    if (respondeu) return;

    await RunEnterAutomationsService({
      ticketId: execucao.ticketId,
      tagId: execucao.tagId,
      companyId: execucao.companyId,
      event: EVENTO_FUNIL_SEM_RESPOSTA,
      actionUserId: null
    });
  } catch (err: any) {
    logger.error(
      `[funil] automação de "funil concluído sem resposta" falhou na execução ${dados?.execucaoId}: ${
        err?.message || err
      }`
    );
  }
};

export default DispararAutomacaoDeFunilConcluidoService;
