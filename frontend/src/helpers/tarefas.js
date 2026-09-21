/**
 * O que a tela precisa saber sobre uma tarefa sem ir ao servidor: em que pé
 * está, como escrever o prazo, que lembretes oferecer.
 *
 * A régua de "vencida/hoje/futura" é a MESMA do `helpers/tarefa.ts` do
 * backend (o card do Kanban recebe a situação já calculada de lá; a lista e
 * o painel calculam aqui para reagir ao relógio sem reconsultar). Se as duas
 * divergirem, o card diria uma cor e a lista outra.
 */

export const SITUACOES = {
  vencida: { rotulo: "Vencida", cor: "#D32F2F" },
  hoje: { rotulo: "Hoje", cor: "#ED6C02" },
  futura: { rotulo: "Agendada", cor: "#2E7D32" },
  sem_prazo: { rotulo: "Sem prazo", cor: "#6B6B6B" },
  concluida: { rotulo: "Concluída", cor: "#6B6B6B" },
};

/** Os lembretes do seletor: minutos antes do prazo. `0` = na hora. */
export const LEMBRETES = [
  { minutos: 0, rotulo: "Na hora" },
  { minutos: 5, rotulo: "5 minutos antes" },
  { minutos: 15, rotulo: "15 minutos antes" },
  { minutos: 30, rotulo: "30 minutos antes" },
  { minutos: 60, rotulo: "1 hora antes" },
  { minutos: 120, rotulo: "2 horas antes" },
  { minutos: 1440, rotulo: "1 dia antes" },
];

const mesmoDia = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export const situacaoDaTarefa = (tarefa, agora = new Date()) => {
  if (!tarefa) return "sem_prazo";
  if (tarefa.status === "concluida") return "concluida";
  if (!tarefa.dueAt) return "sem_prazo";
  const prazo = new Date(tarefa.dueAt);
  if (Number.isNaN(prazo.getTime())) return "sem_prazo";
  if (prazo.getTime() < agora.getTime()) return "vencida";
  if (mesmoDia(prazo, agora)) return "hoje";
  return "futura";
};

const doisDigitos = (n) => String(n).padStart(2, "0");

/**
 * "hoje às 14:30", "amanhã às 09:00", "ter, 23/09 às 14:00", "23/09/2025".
 * Curto porque vai numa linha do card; o instante inteiro fica no `title`.
 */
export const prazoCurto = (dueAt, agora = new Date()) => {
  if (!dueAt) return null;
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return null;
  const hora = `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
  const amanha = new Date(agora);
  amanha.setDate(amanha.getDate() + 1);
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, agora)) return `hoje às ${hora}`;
  if (mesmoDia(d, amanha)) return `amanhã às ${hora}`;
  if (mesmoDia(d, ontem)) return `ontem às ${hora}`;
  const dia = `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`;
  if (d.getFullYear() !== agora.getFullYear()) {
    return `${dia}/${d.getFullYear()} às ${hora}`;
  }
  const semana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][d.getDay()];
  return `${semana}, ${dia} às ${hora}`;
};

export const prazoCompleto = (dueAt) => {
  if (!dueAt) return "";
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * O valor que o `<input type="datetime-local">` aceita — hora LOCAL, sem
 * fuso. `toISOString()` daria UTC e a tarefa das 14h apareceria às 17h.
 */
export const paraDatetimeLocal = (dueAt) => {
  if (!dueAt) return "";
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(
    d.getDate()
  )}T${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
};

/** O caminho inverso: o que o input devolveu vira ISO (instante absoluto). */
export const deDatetimeLocal = (valor) => {
  if (!valor) return null;
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
};

/** Um instante redondo, 1h à frente, para o campo já vir preenchido. */
export const sugestaoDePrazo = (agora = new Date()) => {
  const d = new Date(agora);
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return paraDatetimeLocal(d);
};
