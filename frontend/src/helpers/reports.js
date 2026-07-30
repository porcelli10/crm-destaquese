import moment from "moment";

export const STATUS_LABELS = {
  pending: "Aguardando",
  open: "Em atendimento",
  closed: "Finalizado",
};

export const statusLabel = (status) => STATUS_LABELS[status] || status || "—";

// Cinza para pendente/finalizado e roxo só para o que está acontecendo agora —
// o acento marca estado ativo, não decora a tabela inteira.
export const statusColor = (status) =>
  status === "open" ? "#682EE3" : "#8A8A8A";

/**
 * Minutos → "2h 15m". Zero é um valor legítimo (atendeu na hora); só ausência
 * de dado vira travessão.
 */
export const formatDuration = (minutes) => {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) {
    return "—";
  }

  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;

  if (hours && rest) return `${hours}h ${rest}m`;
  if (hours) return `${hours}h`;
  return `${rest}m`;
};

export const formatDateTime = (value) =>
  value ? moment(value).format("DD/MM/YYYY HH:mm") : "—";
