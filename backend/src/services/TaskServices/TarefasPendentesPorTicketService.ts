import { Op, Sequelize } from "sequelize";
import Task from "../../models/Task";
import User from "../../models/User";
import { situacaoDaTarefa, SituacaoDaTarefa } from "../../helpers/tarefa";

export interface ResumoDeTarefasDoTicket {
  total: number;
  /** A pendente com o prazo mais próximo (sem prazo fica por último). */
  proxima: {
    id: number;
    title: string;
    dueAt: Date | null;
    situacao: SituacaoDaTarefa;
    userName: string | null;
  } | null;
}

/**
 * As tarefas PENDENTES de vários atendimentos numa consulta só — para o card
 * do Kanban, que carrega até 6.522 tickets de uma vez e não pode pagar uma
 * consulta por card. É o mesmo caminho das notas e da O.S. em andamento:
 * `findAll` pelos ids da página, `setDataValue` no ticket.
 *
 * Devolve a MAIS PRÓXIMA e quantas há: o card mostra uma linha, e o "+N"
 * diz que tem mais atrás do detalhe.
 */
const TarefasPendentesPorTicketService = async (
  ticketIds: number[],
  agora: Date = new Date()
): Promise<Record<number, ResumoDeTarefasDoTicket>> => {
  const resultado: Record<number, ResumoDeTarefasDoTicket> = {};
  if (!ticketIds.length) return resultado;

  const tarefas = await Task.findAll({
    where: { ticketId: { [Op.in]: ticketIds }, status: "pendente" },
    attributes: ["id", "ticketId", "title", "dueAt"],
    include: [{ model: User, as: "user", attributes: ["id", "name"] }],
    order: [
      Sequelize.literal('"Task"."dueAt" ASC NULLS LAST'),
      ["id", "ASC"]
    ]
  });

  for (const t of tarefas) {
    const ticketId = Number(t.ticketId);
    const atual = resultado[ticketId];
    if (atual) {
      atual.total += 1;
      continue;
    }
    resultado[ticketId] = {
      total: 1,
      proxima: {
        id: t.id,
        title: t.title,
        dueAt: t.dueAt,
        situacao: situacaoDaTarefa(t, agora),
        userName: (t as any).user?.name ?? null
      }
    };
  }

  return resultado;
};

export default TarefasPendentesPorTicketService;
