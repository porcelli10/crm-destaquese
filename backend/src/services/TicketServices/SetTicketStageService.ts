import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import SincronizarCaixaDoCardService from "../FinancialServices/SincronizarCaixaDoCardService";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { retomarAgenteAoSairDaColuna } from "./AgenteTravadoPelaColunaService";
import { raiaDoFunil } from "../PipelineServices/ResolverPipelineService";

interface Request {
  ticketId: number | string;
  /** coluna de destino; `null` tira o card do funil (volta para "Aberto") */
  tagId: number | null;
  companyId: number;
  /** quem arrastou; vai para a linha do tempo do atendimento */
  actionUserId?: number | null;
  /** sem pessoa: por onde veio (ver SetTicketKanbanColumnService) */
  via?: "automation" | "api" | null;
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
  companyId,
  actionUserId = null,
  via = null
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
    // `manterAgentePausado` entra porque sair do funil é o único caminho que
    // não passa pelo `SetTicketKanbanColumnService` — é aqui que se decide se
    // aquela saída solta o agente.
    attributes: ["id", "name", "manterAgentePausado"]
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

    /*
     * Sair do funil é o único caminho que NÃO passa pelo
     * `SetTicketKanbanColumnService` — ele sempre grava uma coluna. Por isso o
     * registro é feito aqui, e não porque exista uma segunda régua: o destino
     * nulo é o que a tela escreve como "tirado do funil".
     */
    RegistrarEventoDoTicketService({
      ticketId: ticket.id,
      companyId,
      type: "column_changed",
      userId: actionUserId,
      payload: {
        fromTagId: sourceTagId,
        fromTagName: columns.find(c => c.id === sourceTagId)?.name ?? null,
        toTagId: null,
        toTagName: null,
        ...(via && !actionUserId ? { via } : {})
      }
    });

    /*
     * Sair do funil também é sair da coluna — e este é o único caminho que não
     * passa pelo `SetTicketKanbanColumnService`, onde a mesma retomada mora.
     * Sem isto, tirar o card do quadro deixaria o agente pausado para sempre,
     * e sem coluna nenhuma para alguém arrastar e destravar.
     */
    retomarAgenteAoSairDaColuna({
      ticketId: ticket.id,
      companyId,
      colunaAnterior: columns.find(c => c.id === sourceTagId) ?? null,
      colunaDestino: null
    });

    // Saiu da coluna de fechamento: a venda volta a pendente no Caixa.
    await SincronizarCaixaDoCardService({ ticketId: ticket.id, companyId, mudouDeColuna: true });

    await EmitTicketUpdate(ticket.id, companyId);

    dispararAutomacoes({
      ticketId: ticket.id,
      companyId,
      sourceTagId,
      actionUserId,
      // Entrou na raia "Em aberto": ela tem automações próprias, por funil.
      raia: await raiaDoFunil(companyId, ticket.pipelineId)
    });

    return { tagId: null, tagName: null, moved: true };
  }

  const destino = columns.find(c => c.id === Number(tagId));

  if (!destino) {
    throw new AppError("ERR_KANBAN_COLUMN_NOT_FOUND", 404);
  }

  const { moved } = await SetTicketKanbanColumnService({
    ticketId: ticket.id,
    tagId: destino.id,
    companyId,
    actionUserId,
    via
  });

  if (moved) {
    dispararAutomacoes({
      ticketId: ticket.id,
      companyId,
      tagId: destino.id,
      sourceTagId,
      actionUserId,
      // Veio da raia (sem coluna): é a saída DELA que dispara.
      raia: sourceTagId ? null : await raiaDoFunil(companyId, ticket.pipelineId)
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
  sourceTagId,
  actionUserId = null,
  raia = null
}: {
  ticketId: number;
  companyId: number;
  tagId?: number;
  sourceTagId: number | null;
  /** Quem arrastou. Só o aviso de painel usa, para não avisar quem clicou. */
  actionUserId?: number | null;
  /**
   * A raia "Em aberto" do funil do card, quando ela é uma das pontas: o
   * DESTINO (sem `tagId`) ou a ORIGEM (sem `sourceTagId`). A raia não é
   * etiqueta e as automações dela vivem com `tagId` nulo, por funil.
   */
  raia?: { pipelineId: number; nome: string } | null;
}): void => {
  if (!tagId && raia) {
    RunEnterAutomationsService({
      ticketId,
      tagId: null,
      pipelineId: raia.pipelineId,
      nomeDaRaia: raia.nome,
      companyId,
      event: "on_enter",
      actionUserId
    });
  }
  if (tagId && !sourceTagId && raia) {
    RunEnterAutomationsService({
      ticketId,
      tagId: null,
      pipelineId: raia.pipelineId,
      nomeDaRaia: raia.nome,
      companyId,
      event: "on_leave",
      actionUserId
    });
  }

  if (tagId) {
    RunEnterAutomationsService({
      ticketId,
      tagId,
      companyId,
      event: "on_enter",
      actionUserId
    });
  }

  if (sourceTagId && sourceTagId !== tagId) {
    RunEnterAutomationsService({
      ticketId,
      tagId: sourceTagId,
      companyId,
      event: "on_leave",
      actionUserId
    });
  }
};

export default SetTicketStageService;
