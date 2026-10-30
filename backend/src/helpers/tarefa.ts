/**
 * As regras puras da tarefa — o que vale sem banco.
 *
 * Moram aqui, e não no serviço, pelo motivo de sempre: o serviço importa os
 * models, os models puxam o Sequelize, e `config/auth` lança sem
 * `JWT_SECRET`. O que está neste arquivo é testável com `expect` e nada mais.
 */

import { lerRecorrencia, Recorrencia } from "./recorrenciaDaTarefa";

export type SituacaoDaTarefa =
  | "concluida"
  | "vencida"
  | "hoje"
  | "futura"
  | "sem_prazo";

export const TITULO_MAXIMO = 200;
export const DESCRICAO_MAXIMA = 4000;
/** Uma semana. Acima disso o "lembrete" é outra tarefa, não um aviso. */
export const LEMBRETE_MAXIMO_MIN = 7 * 24 * 60;

/** Os lembretes que a tela oferece. `0` = na hora. */
export const LEMBRETES_SUGERIDOS_MIN = [0, 5, 15, 30, 60, 120, 1440];

export interface DadosDaTarefa {
  title?: unknown;
  description?: unknown;
  dueAt?: unknown;
  remindMinutesBefore?: unknown;
  recurrence?: unknown;
}

export interface TarefaNormalizada {
  title: string;
  description: string | null;
  dueAt: Date | null;
  remindMinutesBefore: number;
  notifyAt: Date | null;
  recurrence: Recorrencia | null;
}

/**
 * Lê a data como veio do cliente. Aceita ISO (é o que o `datetime-local`
 * vira depois do `toISOString()`), `Date`, e nulo/vazio como "sem prazo".
 *
 * Data ilegível é ERRO, não "sem prazo": uma tarefa marcada para "amanha 14h"
 * digitado errado que caísse em "sem prazo" nunca avisaria ninguém, e o
 * sintoma seria "marquei e não apitou".
 */
export const lerData = (valor: unknown): Date | null | "invalida" => {
  if (valor === null || valor === undefined || valor === "") return null;
  const d = valor instanceof Date ? valor : new Date(String(valor));
  if (Number.isNaN(d.getTime())) return "invalida";
  return d;
};

/**
 * O instante do aviso: o prazo menos o lembrete. Sem prazo não há aviso.
 *
 * Calculado UMA vez, na gravação, e guardado em coluna — é por ele que o job
 * procura de minuto em minuto, com índice. Recalcular a cada rodada sobre
 * todas as pendentes seria uma varredura por minuto, para sempre.
 */
export const instanteDoAviso = (
  dueAt: Date | null,
  remindMinutesBefore: number
): Date | null => {
  if (!dueAt) return null;
  const min = Number.isFinite(remindMinutesBefore)
    ? Math.max(0, remindMinutesBefore)
    : 0;
  return new Date(dueAt.getTime() - min * 60 * 1000);
};

/**
 * Valida e normaliza o que chegou. Devolve TODOS os erros de uma vez, senão a
 * pessoa salva quatro vezes para achar os quatro — mesma régua da régua de
 * cobrança e do funil de mensagens.
 */
export const normalizarTarefa = (
  dados: DadosDaTarefa
): { ok: true; tarefa: TarefaNormalizada } | { ok: false; erros: string[] } => {
  const erros: string[] = [];

  const title = String(dados.title ?? "").trim();
  if (!title) erros.push("Informe o título da tarefa.");
  else if (title.length > TITULO_MAXIMO) {
    erros.push(`O título passa de ${TITULO_MAXIMO} caracteres.`);
  }

  const descricaoCrua = String(dados.description ?? "").trim();
  // Cortada, não recusada: texto comprido é incômodo; tarefa presa por causa
  // de um comentário é pior. Mesma decisão da observação do motivo de
  // finalização.
  const description = descricaoCrua
    ? descricaoCrua.slice(0, DESCRICAO_MAXIMA)
    : null;

  const data = lerData(dados.dueAt);
  if (data === "invalida") erros.push("A data do prazo não pôde ser lida.");
  const dueAt = data === "invalida" ? null : data;

  let remindMinutesBefore = 0;
  if (
    dados.remindMinutesBefore !== undefined &&
    dados.remindMinutesBefore !== null &&
    dados.remindMinutesBefore !== ""
  ) {
    const n = Number(dados.remindMinutesBefore);
    if (!Number.isInteger(n) || n < 0 || n > LEMBRETE_MAXIMO_MIN) {
      erros.push(
        `O lembrete precisa ser um número de minutos entre 0 e ${LEMBRETE_MAXIMO_MIN}.`
      );
    } else {
      remindMinutesBefore = n;
    }
  }

  const recorrencia = lerRecorrencia(dados.recurrence, dueAt);
  if (recorrencia === "invalida") {
    erros.push("A repetição da tarefa não pôde ser lida.");
  } else if (recorrencia && !dueAt && data !== "invalida") {
    // Repetir exige uma hora para repetir — sem ela não há aviso nenhum, e a
    // tarefa "todo dia" ficaria na lista sem apitar nunca.
    erros.push("Tarefa que se repete precisa de dia e hora.");
  }

  if (remindMinutesBefore > 0 && !dueAt) {
    // Lembrete sem prazo não tem de quê lembrar. Não é erro: cai em zero,
    // porque a tela pode mandar o padrão do seletor com o campo de data vazio.
    remindMinutesBefore = 0;
  }

  if (erros.length) return { ok: false, erros };

  return {
    ok: true,
    tarefa: {
      title,
      description,
      dueAt,
      remindMinutesBefore,
      notifyAt: instanteDoAviso(dueAt, remindMinutesBefore),
      recurrence: recorrencia === "invalida" ? null : recorrencia
    }
  };
};

/**
 * O mesmo dia civil NO BRASIL. O container roda em UTC: das 21h à meia-noite
 * no Brasil o processo já está em amanhã, e uma tarefa das 9h de amanhã
 * viraria "hoje" no card enquanto a tela (no fuso do navegador) diz
 * "agendada". `-03:00` cravado, como `periodoDoRelatorio` e `config/database`.
 */
const diaNoBrasil = (d: Date): string => {
  const b = new Date(d.getTime() - 3 * 60 * 60 * 1000);
  return `${b.getUTCFullYear()}-${b.getUTCMonth()}-${b.getUTCDate()}`;
};
const mesmoDia = (a: Date, b: Date): boolean => diaNoBrasil(a) === diaNoBrasil(b);

/**
 * Em que pé está a tarefa, para a tela agrupar e pintar.
 *
 * "Vencida" é pendente com prazo no passado. Concluída com atraso não é
 * vencida — marcá-la em vermelho para sempre encheria a lista de problema
 * onde não há (a mesma régua do "vencido" do Caixa).
 */
export const situacaoDaTarefa = (
  tarefa: { status: string; dueAt: Date | string | null },
  agora: Date = new Date()
): SituacaoDaTarefa => {
  if (tarefa.status === "concluida") return "concluida";
  if (!tarefa.dueAt) return "sem_prazo";
  const prazo =
    tarefa.dueAt instanceof Date ? tarefa.dueAt : new Date(tarefa.dueAt);
  if (Number.isNaN(prazo.getTime())) return "sem_prazo";
  if (prazo.getTime() < agora.getTime()) return "vencida";
  if (mesmoDia(prazo, agora)) return "hoje";
  return "futura";
};

/**
 * Quem recebe o aviso: o responsável; sem responsável, quem criou.
 *
 * Tarefa sem nenhum dos dois (os dois usuários apagados) não tem para quem
 * apitar — devolve nulo e o job só marca como avisada, para não reprocessar.
 */
export const destinatarioDoAviso = (tarefa: {
  userId: number | null;
  createdBy: number | null;
}): number | null => tarefa.userId ?? tarefa.createdBy ?? null;
