import { Op } from "sequelize";
import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import TicketTag from "../../models/TicketTag";
import { resolveActionsForEvent } from "./acoesDaAutomacao";

// `RunEnterAutomationsService` é carregado SOB DEMANDA (dentro da função), não
// no topo: ele puxa ExecuteAutomationActionsService → socket → config/auth, que
// LANÇA sem JWT_SECRET no ambiente de teste. Como este serviço é importado pelos
// 7 webhooks, um import estático quebraria o carregamento de todas as suítes de
// webhook. Mesma defesa do import tardio em `helpers/colunaDoCard`.

/**
 * Gatilho "Mensagem Recebida" das automações do Kanban (2026-11-04, pedido do
 * Erik/World Tech).
 *
 * Dispara quando o CLIENTE escreve e o card está numa coluna que tem uma
 * automação com esse gatilho. É por coluna, como os outros gatilhos: a
 * automação já nasce presa a um `tagId`, e quem executa as ações é o
 * `RunEnterAutomationsService` — ele já filtra pelo `event`, então não há uma
 * segunda implementação das ações nem do registro de execução.
 *
 * ## Por que o cache
 *
 * Isto roda em TODA mensagem recebida (~4 mil/dia na base). Quase nenhuma
 * empresa usa o gatilho. O cache de 60s guarda, por empresa, QUAIS colunas têm
 * automação de mensagem recebida — e quando não há nenhuma (o caso de quase
 * todas) o serviço sai sem tocar em `TicketTags`. Mesma disciplina do detector
 * de origem do lead, que ordena os filtros do mais barato para o mais caro.
 */
export const EVENTO_MENSAGEM = "message_received";

const TTL_MS = 60 * 1000;
const cachePorEmpresa = new Map<number, { tags: number[]; exp: number }>();

/** Esquece o cache de uma empresa — chamado quando uma automação muda. */
export const invalidarCacheDeMensagemRecebida = (companyId: number): void => {
  cachePorEmpresa.delete(companyId);
};

/** As colunas (tagId) que têm automação de "mensagem recebida" ativa. */
const colunasComGatilho = async (companyId: number): Promise<number[]> => {
  const agora = Date.now();
  const cacheado = cachePorEmpresa.get(companyId);
  if (cacheado && cacheado.exp > agora) return cacheado.tags;

  const automations = await KanbanAutomation.findAll({
    where: { companyId, active: true, tagId: { [Op.ne]: null } },
    attributes: ["tagId", "triggers", "trigger", "action", "config"]
  });

  const tags = Array.from(
    new Set(
      automations
        .filter(a => resolveActionsForEvent(a, EVENTO_MENSAGEM) !== null)
        .map(a => a.tagId)
        .filter((id): id is number => !!id)
    )
  );

  cachePorEmpresa.set(companyId, { tags, exp: agora + TTL_MS });
  return tags;
};

/**
 * Best-effort: nunca lança (roda no pós-processamento do webhook, depois de a
 * mensagem já estar gravada; um erro aqui não pode custar o recebimento).
 */
const RunMessageReceivedAutomationsService = async (
  ticketId: number,
  companyId: number
): Promise<void> => {
  try {
    const tags = await colunasComGatilho(companyId);
    if (!tags.length) return;

    // Em qual dessas colunas o card está agora. Normalmente o card está em uma
    // coluna só (o SetTicketKanbanColumnService tira as outras); o `IN` e o
    // laço cobrem o resto. Os tagId já vêm escopados pela empresa (saíram do
    // KanbanAutomation), então basta o vínculo em TicketTags — que usa o índice
    // `ticket_tags_ticket_id`.
    const vinculos = await TicketTag.findAll({
      where: { ticketId, tagId: { [Op.in]: tags } },
      attributes: ["tagId"]
    });

    const colunasDoCard = Array.from(new Set(vinculos.map(v => v.tagId)));
    if (!colunasDoCard.length) return;

    const { default: RunEnterAutomationsService } = await import(
      "./RunEnterAutomationsService"
    );
    for (const tagId of colunasDoCard) {
      // eslint-disable-next-line no-await-in-loop
      await RunEnterAutomationsService({
        ticketId,
        tagId,
        companyId,
        event: EVENTO_MENSAGEM
      });
    }
  } catch (err: any) {
    logger.error(
      `RunMessageReceivedAutomations (ticket ${ticketId}): ${
        err?.message || err
      }`
    );
  }
};

export default RunMessageReceivedAutomationsService;
