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

export const isValidStatus = (status: string): boolean =>
  SERVICE_ORDER_STATUSES.includes(status as ServiceOrderStatus);

export const statusLabel = (status: string): string =>
  STATUS_LABELS[status] || status;
