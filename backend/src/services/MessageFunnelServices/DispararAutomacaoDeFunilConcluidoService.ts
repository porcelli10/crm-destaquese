import { Op } from "sequelize";

import Message from "../../models/Message";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { logger } from "../../utils/logger";

/**
 * Gatilho de automação de coluna: o funil de mensagem CONCLUIU todos os passos
 * e o lead NUNCA respondeu. É o par de "ao entrar"/"ao sair" — event-driven,
 * sem job por tempo: dispara no instante em que a execução vira `concluido`.
 */
export const EVENTO_FUNIL_SEM_RESPOSTA = "funnel_completed_no_reply";

/**
 * Dispara as automações da COLUNA do funil quando a execução concluiu sem o
 * lead ter respondido nenhuma vez.
 *
 * "Nunca respondeu" é literal: nenhuma mensagem do cliente (`fromMe: false`)
 * depois do início da execução. NÃO é redundância com o `stopOnReply` do funil:
 *  - com `stopOnReply` DESLIGADO, o funil conclui mesmo que o cliente tenha
 *    respondido — e aí o card NÃO deve mover;
 *  - com ele ligado, a resposta só PARA o funil quando o cliente está esperando
 *    a loja; uma resposta seguida de fala da loja (ou um "ok, obrigada", que
 *    desde 18/11 não para o funil) deixa a execução CONCLUIR — e esse lead
 *    respondeu. A guarda aqui cobre os dois casos.
 *
 * O card ainda está na coluna por construção: se tivesse saído, a execução
 * teria parado (Guarda 1 do DispararPassoDoFunilService), não concluído.
 *
 * NUNCA lança: roda dentro do disparo do passo do funil, best-effort — um erro
 * ao mover o card não pode derrubar o funil nem os passos de outras pessoas.
 */
const DispararAutomacaoDeFunilConcluidoService = async (
  execucao: MessageFunnelRun
): Promise<void> => {
  try {
    /*
     * O funil disparado na raia "Em aberto" não tem coluna de origem: a raia
     * não é etiqueta, e o RunEnterAutomationsService precisaria do pipelineId
     * (que a execução não guarda) para achar as automações dela. Fica de fora;
     * o caso do pedido é "coluna com funil → mover para coluna X".
     */
    if (!execucao.tagId) return;

    /*
     * Mesma consulta da Guarda 2 do DispararPassoDoFunilService (o portão "o
     * cliente respondeu?"): qualquer mensagem do cliente depois do início basta
     * para o card NÃO mover. Sem filtro de `isDeleted` de propósito — mensagem
     * apagada ainda é o cliente tendo falado.
     */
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
      `[funil] automação de "funil concluído sem resposta" falhou na execução ${execucao?.id}: ${
        err?.message || err
      }`
    );
  }
};

export default DispararAutomacaoDeFunilConcluidoService;
