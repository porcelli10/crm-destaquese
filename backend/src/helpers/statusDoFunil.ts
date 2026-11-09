/**
 * Em que pé está uma execução de funil.
 *
 * Lista fechada, e **não** ENUM do Postgres: acrescentar valor a um tipo enum
 * exige `ALTER TYPE`, e o `docker-entrypoint.sh` engole erro de migration — a
 * coluna nova falharia calada e o status viraria uma string qualquer. Mesma
 * decisão de `TicketCloseReasons.outcome` e de `TicketOrigins.plataforma`.
 */
export const STATUS_DO_FUNIL = ["andando", "concluido", "parado"] as const;

export type StatusDoFunil = (typeof STATUS_DO_FUNIL)[number];

export const ehStatusDeFunilValido = (valor: unknown): valor is StatusDoFunil =>
  typeof valor === "string" && STATUS_DO_FUNIL.includes(valor as StatusDoFunil);

/**
 * Por que a sequência parou. Vira texto na tela, então é aqui que a frase
 * mora — uma implementação, e não uma string solta em cada guarda.
 */
export const MOTIVO_DE_PARADA = {
  respondeu: "o cliente respondeu",
  decidiu: "o cliente aceitou ou recusou",
  fechouDepoisDaResposta: "o atendimento foi fechado depois da resposta do cliente",
  saiuDaColuna: "o card saiu da coluna",
  janelaFechada: "a janela de 24h fechou",
  semTicket: "o atendimento não existe mais",
  canalSemTemplate: "a conexão do atendimento não envia template (Instagram, Facebook ou WhatsApp não oficial)",
  templateIndisponivel: "o template não está aprovado na conexão do atendimento"
} as const;

export type MotivoDeParada =
  (typeof MOTIVO_DE_PARADA)[keyof typeof MOTIVO_DE_PARADA];

/**
 * Este passo consegue sair com a janela de 24h FECHADA?
 *
 * Só o WhatsApp tem janela (`CANAL_COM_JANELA`), e dentro dele só o template
 * aprovado atravessa. Quem configurou um template no passo está dizendo "este
 * sai de qualquer jeito" — e aí a janela não decide nada.
 *
 * **A mídia não muda a resposta, e isso é o ponto que engana.** Um template com
 * imagem só carrega a imagem se tiver header de mídia aprovado na WABA daquele
 * cliente, e a Meta não aceita ÁUDIO em template de forma nenhuma. Ou seja: o
 * passo com template sai, mas pode sair sem o anexo — quem decide é a WABA, não
 * o CRM, e afirmar aqui que a mídia vai junto seria mentir.
 */
export const passoAtravessaJanelaFechada = (passo: {
  channel?: string | null;
  templateName?: string | null;
}): boolean => {
  if (passo?.channel !== "whatsapp") return true;

  return Boolean(passo?.templateName);
};
