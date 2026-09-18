// Fluxo de status da O.S.:
// aberto → avaliacao → orcamento → aprovado | reprovado → concluido → garantia
//
// Os status são livres para pular etapas (a oficina nem sempre segue a ordem),
// mas só valem os desta lista.

export const SERVICE_ORDER_STATUSES = [
  "aberto",
  "avaliacao",
  "orcamento",
  "aprovado",
  "reprovado",
  "concluido",
  "garantia"
] as const;

export type ServiceOrderStatus = typeof SERVICE_ORDER_STATUSES[number];

export const STATUS_LABELS: Record<string, string> = {
  aberto: "Aberto",
  avaliacao: "Em avaliação",
  orcamento: "Orçamento enviado",
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  concluido: "Concluído",
  garantia: "Em garantia"
};

/*
 * O que ENCERRA uma O.S. — e, por exclusão, o que é "em andamento".
 *
 * `concluido` e `reprovado` são as duas saídas do fluxo; `garantia` vem depois
 * de concluído e é assunto aberto de novo (o aparelho voltou). A régua tem UMA
 * casa: é lida pela automação que recusa abrir uma segunda O.S. no mesmo
 * atendimento, pelo chip da lista de atendimentos, pelo filtro "Com O.S." e
 * pelo painel ao lado da conversa. Duas listas divergiriam justamente no
 * silêncio — o card mostrando uma O.S. que a automação considera fechada.
 */
export const STATUS_QUE_ENCERRAM: string[] = ["concluido", "reprovado"];

export const osEstaEmAndamento = (status: string): boolean =>
  !STATUS_QUE_ENCERRAM.includes(status);

export const isValidStatus = (status: string): boolean =>
  SERVICE_ORDER_STATUSES.includes(status as ServiceOrderStatus);

export const statusLabel = (status: string): string =>
  STATUS_LABELS[status] || status;
