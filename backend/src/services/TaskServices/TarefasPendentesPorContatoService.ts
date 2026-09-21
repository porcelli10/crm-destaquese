import { Op, Sequelize } from "sequelize";
import Task from "../../models/Task";
import User from "../../models/User";
import { situacaoDaTarefa, SituacaoDaTarefa } from "../../helpers/tarefa";

export interface ResumoDeTarefasDoContato {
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
 * As tarefas PENDENTES de vários CONTATOS numa consulta só — para o card do
 * Kanban, que carrega até 6.522 tickets de uma vez e não pode pagar uma
 * consulta por card. É o mesmo caminho das notas e da O.S. em andamento:
 * `findAll` pelos ids da página, `setDataValue` no ticket.
 *
 * ## Por CONTATO, e não por ticket
 *
 * Nasceu por `ticketId` e mudou no mesmo dia (2026-09-21): a tarefa criada
 * pela aba Tarefas amarra ao atendimento MAIS RECENTE do cliente, e ele
 * pode estar em OUTRO funil — o Fabio marcou uma tarefa para um cliente que
 * tinha card no Roleta e no Principal, e ela apareceu só no Roleta. A tarefa
 * é sobre a PESSOA ("ligar para a Maria"), então aparece em todo card dela,
 * a mesma régua do chip de O.S. no atendimento (que também é pelo contato).
 *
 * Devolve a MAIS PRÓXIMA e quantas há: o card mostra uma linha, e o "+N"
 * diz que tem mais atrás do detalhe.
 */
const TarefasPendentesPorContatoService = async (
  contactIds: number[],
  agora: Date = new Date()
): Promise<Record<number, ResumoDeTarefasDoContato>> => {
  const resultado: Record<number, ResumoDeTarefasDoContato> = {};
  const ids = Array.from(new Set(contactIds.filter(Boolean)));
  if (!ids.length) return resultado;

  const tarefas = await Task.findAll({
    where: { contactId: { [Op.in]: ids }, status: "pendente" },
    attributes: ["id", "contactId", "title", "dueAt"],
    include: [{ model: User, as: "user", attributes: ["id", "name"] }],
    order: [
      Sequelize.literal('"Task"."dueAt" ASC NULLS LAST'),
      ["id", "ASC"]
    ]
  });

  for (const t of tarefas) {
    const contactId = Number(t.contactId);
    const atual = resultado[contactId];
    if (atual) {
      atual.total += 1;
      continue;
    }
    resultado[contactId] = {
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

export default TarefasPendentesPorContatoService;
