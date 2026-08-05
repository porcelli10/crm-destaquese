import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import Setting from "../../models/Setting";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";

/** Chave em Settings com o id da coluna de fechamento (por empresa). */
export const KANBAN_CLOSED_TAG_SETTING = "kanbanClosedTagId";

interface Request {
  ticketId: number | string;
  companyId: number;
  value: number | string;
}

interface Response {
  ticket: Ticket;
  /** coluna para onde o card foi movido, ou null se não houve movimento */
  movedToColumn: { id: number; name: string } | null;
}

/**
 * Grava o valor do negócio no card e, quando esse valor é lançado pela
 * primeira vez, move o card para a coluna de fechamento configurada pela
 * empresa (Settings > `kanbanClosedTagId`).
 *
 * O gatilho é a TRANSIÇÃO de "sem valor" para "com valor" — corrigir um valor
 * já existente não mexe na coluna. Sem isso, um card que a equipe moveu para
 * outra coluna depois do fechamento (pós-venda, garantia) voltaria para
 * "Fechado" a cada ajuste de digitação.
 *
 * O fechamento é best-effort: falha ao mover não desfaz a gravação do valor.
 */
const SetKanbanValueService = async ({
  ticketId,
  companyId,
  value
}: Request): Promise<Response> => {
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const anterior = Number(ticket.value) || 0;
  const parsed = Number(value);
  const novo = isNaN(parsed) ? 0 : parsed;

  await ticket.update({ value: novo });

  if (novo <= 0 || anterior > 0) {
    return { ticket, movedToColumn: null };
  }

  try {
    const setting = await Setting.findOne({
      where: { companyId, key: KANBAN_CLOSED_TAG_SETTING }
    });
    const closedTagId = Number(setting?.value);
    if (!closedTagId) {
      return { ticket, movedToColumn: null };
    }

    // A coluna pode ter sido apagada depois de configurada: nesse caso o valor
    // é gravado do mesmo jeito e o card fica onde está.
    const tag = await Tag.findOne({
      where: { id: closedTagId, companyId, kanban: 1 }
    });
    if (!tag) {
      logger.warn(
        `[kanban] coluna de fechamento ${closedTagId} não existe mais (empresa ${companyId})`
      );
      return { ticket, movedToColumn: null };
    }

    const { moved } = await SetTicketKanbanColumnService({
      ticketId: ticket.id,
      tagId: tag.id,
      companyId
    });

    // Automações "ao entrar" só quando o card realmente mudou de coluna —
    // senão um card já em "Fechado" mandaria a mensagem de novo a cada ajuste.
    if (moved) {
      RunEnterAutomationsService({
        ticketId: ticket.id,
        tagId: tag.id,
        companyId,
        event: "on_enter"
      });
    }

    return { ticket, movedToColumn: { id: tag.id, name: tag.name } };
  } catch (err) {
    logger.error(
      `[kanban] falha ao mover o card ${ticket.id} para a coluna de fechamento: ${err}`
    );
    return { ticket, movedToColumn: null };
  }
};

export default SetKanbanValueService;
