import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";

interface Request {
  ticketId: number | string;
  /** coluna de destino; `null` tira o card do funil (volta para "Aberto") */
  tagId: number | null;
  companyId: number;
}

interface Response {
  /** coluna em que o ticket ficou, ou null se saiu do funil */
  tagId: number | null;
  tagName: string | null;
  /** a coluna mudou de fato? (regravar a mesma não conta) */
  moved: boolean;
}

/**
 * Move um atendimento para uma etapa do funil **a partir da tela do ticket**.
 *
 * ## Por que existe, se o Kanban já move
 *
 * A tela do Kanban move o card com duas chamadas cruas — `DELETE
 * /ticket-tags/:id` seguido de `PUT /ticket-tags/:id/:tagId` —, o que tem dois
 * problemas que não queremos repetir aqui:
 *
 * 1. **Não é atômico.** Falhando a segunda chamada, o card fica sem coluna
 *    nenhuma, e o atendente vê o lead sumir do funil.
 * 2. **Não valida empresa.** O `PUT /ticket-tags/:ticketId/:tagId` grava o
 *    vínculo sem conferir se a tag ou o ticket são da empresa de quem chamou.
 *
 * Aqui as duas coisas são resolvidas antes de tocar no banco, e a troca em si
 * passa pelo `SetTicketKanbanColumnService`, que é a implementação única.
 *
 * ## As automações são disparadas, de propósito
 *
 * Arrastar o card dispara as automações de entrada e saída; mover pelo ticket
 * faz o mesmo. A mesma ação precisa ter o mesmo efeito, senão a equipe
 * descobre — pelo cliente não avisado — que mover "pelo lugar errado" não roda
 * a automação. Best-effort e sem `await`, como no arrastar: automação que
 * demora não pode segurar a resposta da tela.
 */
const SetTicketStageService = async ({
  ticketId,
  tagId,
  companyId
}: Request): Promise<Response> => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId }
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  // As colunas do funil da empresa. Serve para descobrir a origem (necessária
  // para a automação de saída) e para validar o destino sem uma segunda ida ao
  // banco.
  const columns = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id", "name"]
  });

  const columnIds = columns.map(c => c.id);

  const atual = columnIds.length
    ? await TicketTag.findOne({
        where: { ticketId: ticket.id, tagId: { [Op.in]: columnIds } }
      })
    : null;

  const sourceTagId = atual?.tagId ?? null;

  // Sair do funil: remove as colunas e pronto. O `SetTicketKanbanColumnService`
  // sempre grava uma coluna, então este caminho não passa por ele.
  if (tagId === null) {
    if (!sourceTagId) {
      return { tagId: null, tagName: null, moved: false };
    }

    await TicketTag.destroy({
      where: { ticketId: ticket.id, tagId: { [Op.in]: columnIds } }
    });
    await EmitTicketUpdate(ticket.id, companyId);

    dispararAutomacoes({ ticketId: ticket.id, companyId, sourceTagId });

    return { tagId: null, tagName: null, moved: true };
  }

  const destino = columns.find(c => c.id === Number(tagId));

  if (!destino) {
    throw new AppError("ERR_KANBAN_COLUMN_NOT_FOUND", 404);
  }

  const { moved } = await SetTicketKanbanColumnService({
    ticketId: ticket.id,
    tagId: destino.id,
    companyId
  });

  if (moved) {
    dispararAutomacoes({
      ticketId: ticket.id,
      companyId,
      tagId: destino.id,
      sourceTagId
    });
  }

  return { tagId: destino.id, tagName: destino.name, moved };
};

/**
 * Entrada no destino e saída da origem, na mesma ordem e com a mesma regra que
 * a tela do Kanban usa. Sem `await`: é best-effort.
 */
const dispararAutomacoes = ({
  ticketId,
  companyId,
  tagId,
  sourceTagId
}: {
  ticketId: number;
  companyId: number;
  tagId?: number;
  sourceTagId: number | null;
}): void => {
  if (tagId) {
    RunEnterAutomationsService({
      ticketId,
      tagId,
      companyId,
      event: "on_enter"
    });
  }

  if (sourceTagId && sourceTagId !== tagId) {
    RunEnterAutomationsService({
      ticketId,
      tagId: sourceTagId,
      companyId,
      event: "on_leave"
    });
  }
};

export default SetTicketStageService;
