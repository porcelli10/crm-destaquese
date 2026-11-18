import { QueryTypes } from "sequelize";
import Tag from "../../models/Tag";
import TicketCloseReason from "../../models/TicketCloseReason";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import { pipelineDoTicket } from "../PipelineServices/ResolverPipelineService";
import { EH_COLUNA_DE_FECHAMENTO } from "../ReportService/fechamentoPorOrigem";
import { logger } from "../../utils/logger";

interface Request {
  ticket: { id: number; pipelineId?: number | null; closeReasonId?: number | null };
  companyId: number;
  /** Quem finalizou. Vira o autor da troca de coluna — é o vendedor da venda. */
  actionUserId?: number | null;
  /**
   * Quem finalizou MARCOU "mover para a coluna de fechamento" (2026-11-18):
   * move com qualquer motivo, ou sem motivo nenhum.
   */
  forcar?: boolean;
}

interface Response {
  /** coluna para onde o card foi, ou null se não houve movimento */
  movedToColumn: { id: number; name: string } | null;
}

/**
 * Sem coluna principal marcada no funil: a primeira coluna de fechamento do
 * quadro (papel 'closed' ou nome de fechamento), na ordem em que aparece.
 */
const primeiraColunaDeFechamento = async (
  companyId: number,
  pipelineId: number
): Promise<number | null> => {
  // Import tardio, como em `helpers/colunaDoCard`: carregar o banco no import
  // quebra as suítes que mockam os models.
  const { default: sequelize } = await import("../../database");
  const rows: any[] = await sequelize.query(
    `SELECT tg."id"
       FROM "Tags" tg
       JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      WHERE tg."companyId" = :companyId
        AND tg."kanban" = 1
        AND tg."pipelineId" = :pipelineId
        AND COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)
      ORDER BY tg."position" ASC NULLS LAST, tg."id" ASC
      LIMIT 1`,
    { replacements: { companyId, pipelineId }, type: QueryTypes.SELECT }
  );
  const id = Number(rows[0]?.id);
  return id > 0 ? id : null;
};

/**
 * Para onde o card iria ao ser fechado: a coluna PRINCIPAL do funil
 * (`Pipelines.closedTagId`) ou, sem ela, a primeira coluna de fechamento do
 * quadro. `null` quando o funil não tem nenhuma. Usada também pelo modal de
 * finalizar, para dizer o nome da coluna na caixa de marcar.
 */
export const colunaDeFechamentoDoCard = async (
  companyId: number,
  pipelineId?: number | null
): Promise<Tag | null> => {
  let destinoId = await getClosedTagId(companyId, { pipelineId } as any);
  if (!destinoId) {
    const funil = await pipelineDoTicket(companyId, pipelineId);
    destinoId = funil ? await primeiraColunaDeFechamento(companyId, funil) : null;
  }
  if (!destinoId) return null;

  // A coluna marcada pode ter sido apagada depois: o card fica onde está.
  const tag = await Tag.findOne({ where: { id: destinoId, companyId, kanban: 1 } });
  if (!tag) {
    logger.warn(
      `[kanban] coluna de fechamento ${destinoId} não existe mais (empresa ${companyId})`
    );
    return null;
  }
  return tag;
};

/**
 * Finalizar com motivo GANHO leva o card para a coluna de fechamento
 * (2026-11-06, decisão do Fábio).
 *
 * Medido na IBTECH (empresa do Igor), semana de 31/10 a 06/11: ~255 ganhos no
 * painel e só 165 entradas na coluna "5 - FINALIZADO". A equipe finalizava com
 * "Ganho" sem arrastar o card, e tudo que lê a COLUNA — o relatório semanal do
 * grupo, a conversão devolvida à Meta e ao Google, a comissão, o Caixa — não
 * via a venda. Pedir o arrasto era depender de processo; o motivo já diz que é
 * venda.
 *
 * As mesmas regras do lançamento de valor (`SetKanbanValueService`):
 * - vai para a coluna PRINCIPAL do funil do card (`Pipelines.closedTagId`); sem
 *   principal, para a primeira coluna de fechamento do quadro;
 * - card que já está em QUALQUER coluna de fechamento fica onde está — mover
 *   para a principal só o tiraria da etapa em que a equipe o pôs;
 * - as automações "ao entrar" rodam só quando o card mudou de coluna de fato.
 *
 * Só o GANHO move. Perda e neutro não mexem na coluna.
 *
 * Best-effort: NUNCA lança. Falhar aqui não pode impedir a finalização.
 */
const MoverParaFechamentoAoGanharService = async ({
  ticket,
  companyId,
  actionUserId = null,
  forcar = false
}: Request): Promise<Response> => {
  const nada: Response = { movedToColumn: null };
  try {
    if (!forcar) {
      const motivoId = Number(ticket.closeReasonId);
      if (!(motivoId > 0)) return nada;

      const motivo = await TicketCloseReason.findOne({
        where: { id: motivoId, companyId },
        attributes: ["id", "outcome"]
      });
      if (!motivo || motivo.outcome !== "ganho") return nada;
    }

    if (await cardNaColunaDeFechamento(ticket.id, companyId)) return nada;

    const tag = await colunaDeFechamentoDoCard(companyId, ticket.pipelineId);
    if (!tag) return nada;

    /*
     * Imports tardios, e é o ponto: o `SetTicketKanbanColumnService` importa o
     * `UpdateTicketService`, que é quem chama este serviço. No topo do arquivo
     * fecharia um ciclo, e em CommonJS um ciclo entrega `undefined` em silêncio.
     */
    const { default: SetTicketKanbanColumnService } = await import(
      "./SetTicketKanbanColumnService"
    );
    const { moved } = await SetTicketKanbanColumnService({
      ticketId: ticket.id,
      tagId: tag.id,
      companyId,
      actionUserId
    });

    if (moved) {
      const { default: RunEnterAutomationsService } = await import(
        "../KanbanAutomationServices/RunEnterAutomationsService"
      );
      // Sem `await`: automação manda template, e isso não pode segurar o botão
      // Finalizar. O serviço nunca rejeita.
      RunEnterAutomationsService({
        ticketId: ticket.id,
        tagId: tag.id,
        companyId,
        event: "on_enter",
        actionUserId
      });
    }

    return { movedToColumn: moved ? { id: tag.id, name: tag.name } : null };
  } catch (err: any) {
    logger.error(
      `[kanban] falha ao mover o card ${ticket?.id} para a coluna de fechamento ao finalizar com ganho: ${err?.message || err}`
    );
    return nada;
  }
};

export default MoverParaFechamentoAoGanharService;
