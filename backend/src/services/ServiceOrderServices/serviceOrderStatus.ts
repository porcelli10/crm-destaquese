// Fluxo de status da O.S.:
// aberto → avaliacao → orcamento → aprovado | reprovado → concluido → garantia
//                                    └→ sem_reparo (avaliado e não tem conserto)
//
// Os status são livres para pular etapas (a oficina nem sempre segue a ordem),
// mas só valem os desta lista.

export const SERVICE_ORDER_STATUSES = [
  "aberto",
  "avaliacao",
  "orcamento",
  "aprovado",
  "reprovado",
  "sem_reparo",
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
  sem_reparo: "Sem reparo",
  concluido: "Concluído",
  garantia: "Em garantia",
  // Não é status (não está em SERVICE_ORDER_STATUSES): é a linha do histórico
  // gravada pelo "Registrar entrega" (2026-11-30).
  entregue: "Entregue ao cliente"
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
/*
 * `sem_reparo` (2026-11-17) é a terceira saída: o aparelho foi avaliado e não
 * tem conserto. Antes só cabia em `reprovado`, que é o CLIENTE recusar o
 * orçamento — o agente dizia "Reprovado" a quem perguntava por um aparelho que
 * a loja não consegue consertar. Veio da migração do InforOS da Rapha Tech
 * (77 O.S. "Sem reparo"), mas toda assistência tem o caso. Como `reprovado`,
 * encerra; a entrega ao cliente é a data de saída (`closedAt`), não um status.
 */
export const STATUS_QUE_ENCERRAM: string[] = ["concluido", "reprovado", "sem_reparo"];

export const osEstaEmAndamento = (status: string): boolean =>
  !STATUS_QUE_ENCERRAM.includes(status);

/*
 * Status em que o serviço foi entregue e a data de saída (`closedAt`) tem de
 * existir: é por ela que a Margem e a comissão do técnico cortam o período.
 * `garantia` vem depois de concluído — o serviço foi feito e cobrado.
 */
export const STATUS_COM_SERVICO_ENTREGUE: string[] = ["concluido", "garantia"];

export const osTemDataDeSaidaObrigatoria = (status: string): boolean =>
  STATUS_COM_SERVICO_ENTREGUE.includes(status);

export const isValidStatus = (status: string): boolean =>
  SERVICE_ORDER_STATUSES.includes(status as ServiceOrderStatus);

export const statusLabel = (status: string): string =>
  STATUS_LABELS[status] || status;

/**
 * O nome que a O.S. mostra: a situação da empresa, quando ela está numa
 * (2026-12-03), senão a etapa fixa. Quem chama precisa ter incluído
 * `situation` na consulta.
 */
export const rotuloDaOs = (os: { status: string; situation?: { name?: string | null } | null }): string =>
  (os.situation && os.situation.name) || statusLabel(os.status);
