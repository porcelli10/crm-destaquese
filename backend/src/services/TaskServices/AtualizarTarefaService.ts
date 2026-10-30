import Task from "../../models/Task";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { instanteDoAviso, normalizarTarefa } from "../../helpers/tarefa";
import {
  mesmaRecorrencia,
  ocorrenciaAposConcluir,
  primeiraOcorrencia
} from "../../helpers/recorrenciaDaTarefa";
import { carregarTarefa, emitirTarefa, tarefaDaEmpresa } from "./comum";
import { resolverVinculo } from "./vinculoDaTarefa";

interface Request {
  id: number | string;
  companyId: number;
  title?: unknown;
  description?: unknown;
  dueAt?: unknown;
  remindMinutesBefore?: unknown;
  /** Repetição; `null` volta a ser tarefa única. Ausente não mexe. */
  recurrence?: unknown;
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
 * - **Concluir uma RECORRENTE não a fecha**: ela anda para a próxima
 *   ocorrência e continua pendente, com o aviso rearmado. "Feito por hoje" —
 *   e amanhã às 17h apita de novo. Para parar de vez: tirar a repetição ou
 *   excluir.
 */
const AtualizarTarefaService = async ({
  id,
  companyId,
  title,
  description,
  dueAt,
  remindMinutesBefore,
  recurrence,
  userId,
  ticketId,
  contactId,
  status
}: Request): Promise<Task> => {
  const tarefa = await tarefaDaEmpresa(id, companyId);
  const mudancas: Record<string, any> = {};
  const agora = new Date();

  const mexeuNoTexto = title !== undefined || description !== undefined;
  const mexeuNaRepeticao = recurrence !== undefined;
  const mexeuNoPrazo =
    dueAt !== undefined || remindMinutesBefore !== undefined || mexeuNaRepeticao;

  if (mexeuNoTexto || mexeuNoPrazo) {
    const normalizada = normalizarTarefa({
      title: title !== undefined ? title : tarefa.title,
      description: description !== undefined ? description : tarefa.description,
      dueAt: dueAt !== undefined ? dueAt : tarefa.dueAt,
      remindMinutesBefore:
        remindMinutesBefore !== undefined
          ? remindMinutesBefore
          : tarefa.remindMinutesBefore,
      recurrence: mexeuNaRepeticao ? recurrence : tarefa.recurrence
    });
    if (normalizada.ok === false) {
      throw new AppError(normalizada.erros.join(" "), 400);
    }
    if (mexeuNoTexto) {
      mudancas.title = normalizada.tarefa.title;
      mudancas.description = normalizada.tarefa.description;
    }
    if (mexeuNoPrazo) {
      const rec = normalizada.tarefa.recurrence;
      let novoPrazo = normalizada.tarefa.dueAt;
      const regraMudou = !mesmaRecorrencia(rec, tarefa.recurrence);
      const prazoDigitadoMudou =
        (tarefa.dueAt ? tarefa.dueAt.getTime() : null) !==
        (novoPrazo ? novoPrazo.getTime() : null);
      // Só reposiciona quando a regra ou o prazo MUDARAM. O modal reenvia o
      // prazo em toda edição; reposicionar sempre faria corrigir o título de
      // um lembrete atrasado das 17h pular a ocorrência de hoje sem avisar.
      if (rec && novoPrazo && (regraMudou || prazoDigitadoMudou)) {
        novoPrazo = primeiraOcorrencia(rec, novoPrazo, agora);
      }
      mudancas.recurrence = rec;
      mudancas.dueAt = novoPrazo;
      mudancas.remindMinutesBefore = normalizada.tarefa.remindMinutesBefore;
      mudancas.notifyAt = instanteDoAviso(
        novoPrazo,
        normalizada.tarefa.remindMinutesBefore
      );
      // Virou recorrente uma tarefa já concluída: ela volta a valer.
      if (rec && tarefa.status === "concluida" && status === undefined) {
        mudancas.status = "pendente";
      }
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
    const rec =
      mudancas.recurrence !== undefined ? mudancas.recurrence : tarefa.recurrence;
    const prazoAtual =
      mudancas.dueAt !== undefined ? mudancas.dueAt : tarefa.dueAt;
    if (status === "concluida" && rec && prazoAtual) {
      const proxima = ocorrenciaAposConcluir(rec, prazoAtual, agora);
      if (proxima) {
        const min =
          mudancas.remindMinutesBefore !== undefined
            ? mudancas.remindMinutesBefore
            : tarefa.remindMinutesBefore;
        mudancas.status = "pendente";
        mudancas.completedAt = agora;
        mudancas.dueAt = proxima;
        mudancas.notifyAt = instanteDoAviso(proxima, min);
        mudancas.notifiedAt = null;
      } else {
        // Regra sem próxima data possível: conclui de vez em vez de travar.
        mudancas.status = "concluida";
        mudancas.completedAt = agora;
      }
    } else if (status !== tarefa.status) {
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
