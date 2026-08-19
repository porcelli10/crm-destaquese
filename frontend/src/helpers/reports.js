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
 * Por onde a equipe respondeu — o vocabulário é UM só, e mora aqui.
 *
 * O cartão do resumo, a coluna da tabela, o filtro e a legenda do gráfico
 * leem desta tabela. Com o rótulo escrito em cada tela, o dia em que
 * "Celular" virasse "Pelo aparelho" num lugar só produziria exatamente o
 * efeito que esta métrica existe para desfazer: duas telas contando a mesma
 * coisa com nomes diferentes.
 *
 * As cores passam por `tagTones` quando viram etiqueta: fundo claro e escrita
 * escura do mesmo matiz, legível nos dois modos. Cinza para o que é ausência
 * de dado — ele não deve competir com o que é medição.
 */
export const ANSWER_CHANNELS = {
  phone: {
    label: "Celular",
    color: "#B45309",
    description: "Respondido pelo app WhatsApp Business do aparelho",
  },
  crm: {
    label: "CRM",
    color: "#682EE3",
    description: "Respondido pelo painel, por um atendente",
  },
  both: {
    label: "Celular e CRM",
    color: "#0F766E",
    description: "A mesma conversa foi tocada pelos dois lados",
  },
  ai: {
    label: "Só a IA",
    color: "#BFBFBF",
    description: "Nenhuma pessoa respondeu — só o agente",
  },
  unknown: {
    label: "Sem autoria",
    color: "#BFBFBF",
    description:
      "Respondido antes de 07/08/2026, quando o sistema ainda não registrava por onde a resposta saiu",
  },
  /*
   * Respondido, mas não por aqui: a conversa entrou por importação (o
   * histórico do CRM antigo, o export do agente de IA).
   *
   * Esta classe existe porque sem ela a tela mentiria na maior empresa. Na
   * IBTECH, 1.231 dos 1.235 atendimentos de agosto têm resposta e só 49 foram
   * respondidos pelo CRM — os outros apareceriam como "sem resposta", e o
   * gestor iria atrás de um problema de atendimento que não existe.
   */
  imported: {
    label: "Fora do CRM",
    color: "#BFBFBF",
    description:
      "A conversa foi respondida, mas a resposta entrou por importação — não saiu por este sistema",
  },
  none: {
    label: "Sem resposta",
    color: "#BFBFBF",
    description: "Ninguém respondeu este atendimento",
  },
};

export const answerChannel = (value) =>
  ANSWER_CHANNELS[value] || ANSWER_CHANNELS.none;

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
