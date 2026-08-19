import moment from "moment";

/*
 * O vocabulário da operação, e ele é UM só no sistema inteiro (2026-08-19):
 * `pending` é o que está com o agente de IA e `open` é o que uma pessoa
 * assumiu. As abas de Atendimentos, o Dashboard e esta tela dizem o mesmo —
 * dois nomes para o mesmo estado é o que faz um relatório "não bater" com a
 * tela ao lado.
 *
 * Os nomes técnicos não mudaram: no banco continua `pending`/`open`, e é isso
 * que a API, os webhooks e o agente falam.
 */
export const STATUS_LABELS = {
  pending: "FixIA",
  open: "Equipe",
  closed: "Finalizado",
};

export const statusLabel = (status) => STATUS_LABELS[status] || status || "—";

// Cinza para pendente/finalizado e roxo só para o que está acontecendo agora —
// o acento marca estado ativo, não decora a tabela inteira.
export const statusColor = (status) =>
  status === "open" ? "#682EE3" : "#8A8A8A";

/**
 * Minutos → "26s", "12m", "2h 15m". Zero é um valor legítimo (respondeu na
 * hora); só ausência de dado vira travessão.
 *
 * Os segundos existem porque a mediana de resposta do agente de IA fica abaixo
 * de um minuto nos dias bons — arredondar tudo para minuto mostraria "0m" no
 * melhor resultado da operação.
 */
export const formatDuration = (minutes) => {
  const value = Number(minutes);
  if (minutes === null || minutes === undefined || !Number.isFinite(value)) {
    return "—";
  }

  const total = Math.max(0, value);
  if (total < 1) return `${Math.round(total * 60)}s`;

  const whole = Math.round(total);
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  if (hours && rest) return `${hours}h ${rest}m`;
  if (hours) return `${hours}h`;
  return `${rest}m`;
};

export const formatDateTime = (value) =>
  value ? moment(value).format("DD/MM/YYYY HH:mm") : "—";
