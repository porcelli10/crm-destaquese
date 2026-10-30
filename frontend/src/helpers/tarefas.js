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

/**
 * A repetição como a tela a escolhe. O formato gravado é o do backend
 * (`helpers/recorrenciaDaTarefa.ts`): `{tipo:"semanal", dias:[0..6]}` ou
 * `{tipo:"mensal", dia}`. "Todo dia" e "dias úteis" são só atalhos do
 * semanal — um formato só para o servidor entender.
 */
export const DIAS_DA_SEMANA = [
  { valor: 0, curto: "D", nome: "dom" },
  { valor: 1, curto: "S", nome: "seg" },
  { valor: 2, curto: "T", nome: "ter" },
  { valor: 3, curto: "Q", nome: "qua" },
  { valor: 4, curto: "Q", nome: "qui" },
  { valor: 5, curto: "S", nome: "sex" },
  { valor: 6, curto: "S", nome: "sáb" },
];

export const REPETICOES = [
  { valor: "nao", rotulo: "Não repetir" },
  { valor: "diario", rotulo: "Todo dia" },
  { valor: "uteis", rotulo: "De segunda a sexta" },
  { valor: "semanal", rotulo: "Dias da semana escolhidos" },
  { valor: "mensal", rotulo: "Todo mês, no mesmo dia" },
];

/** O que o seletor mostra para uma regra gravada. */
export const opcaoDaRecorrencia = (rec) => {
  if (!rec) return { opcao: "nao", dias: [] };
  if (rec.tipo === "mensal") return { opcao: "mensal", dias: [] };
  const dias = [...(rec.dias || [])].map(Number).sort((a, b) => a - b);
  if (dias.length === 7) return { opcao: "diario", dias };
  if (dias.join() === "1,2,3,4,5") return { opcao: "uteis", dias };
  return { opcao: "semanal", dias };
};

/** O caminho inverso: o que o seletor escolheu vira a regra a gravar. */
export const recorrenciaDaOpcao = (opcao, dias) => {
  if (opcao === "diario") return { tipo: "semanal", dias: [0, 1, 2, 3, 4, 5, 6] };
  if (opcao === "uteis") return { tipo: "semanal", dias: [1, 2, 3, 4, 5] };
  if (opcao === "semanal") return { tipo: "semanal", dias };
  if (opcao === "mensal") return { tipo: "mensal" };
  return null;
};

/** "Todo dia às 17:00", "Seg a sex às 09:00", "Todo dia 5 às 10:00". */
export const descreverRecorrencia = (rec, dueAt) => {
  if (!rec) return "";
  const d = dueAt ? new Date(dueAt) : null;
  const hora =
    d && !Number.isNaN(d.getTime())
      ? ` às ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`
      : "";
  if (rec.tipo === "mensal") return `Todo dia ${rec.dia} do mês${hora}`;
  const dias = [...(rec.dias || [])].map(Number).sort((a, b) => a - b);
  if (dias.length === 7) return `Todo dia${hora}`;
  if (dias.join() === "1,2,3,4,5") return `Seg a sex${hora}`;
  const nomes = dias.map((n) => DIAS_DA_SEMANA[n].nome);
  const lista =
    nomes.length === 1
      ? nomes[0]
      : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
  return `${lista.charAt(0).toUpperCase()}${lista.slice(1)}${hora}`;
};

/**
 * A frase depois de marcar a caixa. Na recorrente, concluir não fecha a
 * tarefa — ela volta na próxima repetição, e a frase diz quando. Sem isso a
 * pessoa veria a tarefa "concluída" continuar na lista e acharia defeito.
 */
export const mensagemAoAlternar = (antes, depois) => {
  if (antes.status === "concluida") return "Tarefa reaberta.";
  if (depois?.recurrence && depois.status === "pendente") {
    const proxima = prazoCurto(depois.dueAt);
    return proxima ? `Feito por esta vez. Próxima: ${proxima}.` : "Feito por esta vez.";
  }
  return "Tarefa concluída.";
};
