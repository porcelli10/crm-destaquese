import Task from "../../models/Task";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { instanteDoAviso, normalizarTarefa } from "../../helpers/tarefa";
import { carregarTarefa, emitirTarefa, tarefaDaEmpresa } from "./comum";
import { resolverVinculo } from "./vinculoDaTarefa";

interface Request {
  id: number | string;
  companyId: number;
  title?: unknown;
  description?: unknown;
  dueAt?: unknown;
  remindMinutesBefore?: unknown;
  userId?: number | string | null;
  /** Troca o cliente/atendimento da tarefa; `null` desamarra. Ausente não mexe. */
  ticketId?: number | string | null;
  contactId?: number | string | null;
  /** `"pendente"` reabre; `"concluida"` conclui. Ausente não mexe. */
  status?: unknown;
}

/**
 * Edita uma tarefa, inclusive concluir e reabrir.
 *
 * - **Campo ausente não mexe no gravado** (`undefined` é "não veio"): o botão
 *   de concluir manda só `status`, e sem essa guarda ele apagaria título e
 *   prazo. `null` explícito, esse, limpa (tira o prazo, tira o responsável).
 * - **Mudar o prazo ou o lembrete REARMA o aviso** (`notifiedAt` volta a
 *   nulo). Sem isso, adiar uma tarefa já avisada nunca avisaria de novo —
 *   e adiar é justamente o caso em que a pessoa quer ser lembrada outra vez.
 * - **Reabrir também rearma**, pelo mesmo motivo. Concluir grava
 *   `completedAt`; reabrir o limpa.
 */
const AtualizarTarefaService = async ({
  id,
  companyId,
  title,
  description,
  dueAt,
  remindMinutesBefore,
  userId,
  ticketId,
  contactId,
  status
}: Request): Promise<Task> => {
  const tarefa = await tarefaDaEmpresa(id, companyId);
  const mudancas: Record<string, any> = {};

  const mexeuNoTexto = title !== undefined || description !== undefined;
  const mexeuNoPrazo = dueAt !== undefined || remindMinutesBefore !== undefined;

  if (mexeuNoTexto || mexeuNoPrazo) {
    const normalizada = normalizarTarefa({
      title: title !== undefined ? title : tarefa.title,
      description: description !== undefined ? description : tarefa.description,
      dueAt: dueAt !== undefined ? dueAt : tarefa.dueAt,
      remindMinutesBefore:
        remindMinutesBefore !== undefined
          ? remindMinutesBefore
          : tarefa.remindMinutesBefore
    });
    if (normalizada.ok === false) {
      throw new AppError(normalizada.erros.join(" "), 400);
    }
    if (mexeuNoTexto) {
      mudancas.title = normalizada.tarefa.title;
      mudancas.description = normalizada.tarefa.description;
    }
    if (mexeuNoPrazo) {
      mudancas.dueAt = normalizada.tarefa.dueAt;
      mudancas.remindMinutesBefore = normalizada.tarefa.remindMinutesBefore;
      mudancas.notifyAt = normalizada.tarefa.notifyAt;
      const prazoMudou =
        (tarefa.dueAt ? tarefa.dueAt.getTime() : null) !==
          (mudancas.dueAt ? mudancas.dueAt.getTime() : null) ||
        tarefa.remindMinutesBefore !== mudancas.remindMinutesBefore;
      if (prazoMudou) mudancas.notifiedAt = null;
    }
  }

  if (userId === null) {
    mudancas.userId = null;
  } else if (userId !== undefined && userId !== "") {
    const u = await User.findOne({
      where: { id: Number(userId), companyId },
      attributes: ["id"]
    });
    if (!u) throw new AppError("ERR_NO_USER_FOUND", 404);
    mudancas.userId = u.id;
  }

  const vinculo = await resolverVinculo(companyId, ticketId, contactId);
  if (vinculo) {
    mudancas.ticketId = vinculo.ticketId;
    mudancas.contactId = vinculo.contactId;
  }

  if (status !== undefined) {
    if (status !== "pendente" && status !== "concluida") {
      throw new AppError("Situação inválida.", 400);
    }
    if (status !== tarefa.status) {
      mudancas.status = status;
      mudancas.completedAt = status === "concluida" ? new Date() : null;
      if (status === "pendente") {
        // Reaberta: o aviso vale de novo, se o prazo ainda não passou.
        mudancas.notifiedAt = null;
        const dueAt = mudancas.dueAt !== undefined ? mudancas.dueAt : tarefa.dueAt;
        const min =
          mudancas.remindMinutesBefore !== undefined
            ? mudancas.remindMinutesBefore
            : tarefa.remindMinutesBefore;
        mudancas.notifyAt = instanteDoAviso(dueAt, min);
      }
    }
  }

  if (Object.keys(mudancas).length) {
    await tarefa.update(mudancas);
  }

  const completa = (await carregarTarefa(tarefa.id)) || tarefa;
  emitirTarefa(companyId, "update", completa);
  return completa;
};

export default AtualizarTarefaService;
