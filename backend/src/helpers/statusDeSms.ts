/**
 * O status de entrega de um SMS: a escala do CRM e a tradução da do Dizparos.
 *
 * ## Por que existe uma escala nossa
 *
 * Cada provedor tem a sua. O Dizparos numera (2000 tentando, 2001 enviado,
 * 2002 entregue, 2003 não entregue, 2004 rejeitado no broker) e ainda tem uma
 * família SEPARADA para recusa de validação (1000 a 1006). A Comtele responde
 * palavras em inglês (`Delivered`, `Sent`). Guardar o número cru do Dizparos
 * na coluna faria o próximo provedor precisar de uma segunda coluna, e a tela
 * de um `if` por provedor.
 *
 * É a mesma decisão já tomada no `ack` das mensagens: **a escala é UMA**, e
 * todo canal novo traduz a dele para ela (ver `WABAServices/ackOficial.ts`).
 *
 * ## O código cru NÃO é jogado fora
 *
 * `statusCode` guarda o número que o provedor mandou, porque a nossa escala
 * colapsa coisas que ele separa: "Lista negra" (1004) e "Rejeitado no broker"
 * (2004) são as duas `rejeitado` aqui, e são problemas diferentes — um é o
 * destinatário que pediu para não receber, o outro é a operadora recusando.
 * Quem for depurar precisa do número; quem só olha a tela precisa da palavra.
 */

export type StatusDeSms =
  /** o provedor aceitou o POST; nenhum evento chegou ainda */
  | "aceito"
  | "enviando"
  | "enviado"
  | "entregue"
  | "nao_entregue"
  | "rejeitado";

/**
 * Para a tela pintar sem repetir a regra.
 *
 * O painel escrevia `/deliver/i` e `/reject|fail|error/i` em JavaScript, sobre
 * a palavra crua da Comtele — e "entregue", da nossa escala, não casa com
 * `/deliver/i`. Duas réguas divergiriam exatamente no provedor novo, que é o
 * caso que a tela ainda não viu.
 */
export type ResultadoDeSms = "entregue" | "falhou" | "andamento";

/** Os tipos de STATUS do Dizparos (família 2000). */
const STATUS_POR_TIPO: Record<number, StatusDeSms> = {
  2000: "enviando",
  2001: "enviado",
  2002: "entregue",
  2003: "nao_entregue",
  2004: "rejeitado",

  /*
   * A família 1000 é o webhook de INVÁLIDO — recusa de validação, antes de
   * sair. Todos viram `rejeitado`: do ponto de vista de quem mandou, a
   * mensagem não chegou e não vai chegar. O motivo continua legível em
   * `statusCode` e no rótulo.
   */
  1000: "rejeitado",
  1001: "rejeitado",
  1002: "rejeitado",
  1003: "rejeitado",
  1004: "rejeitado",
  1005: "rejeitado",
  1006: "rejeitado"
};

/** Resposta do destinatário. NÃO é status de entrega — ver `ehResposta`. */
export const TIPO_RESPOSTA = 3000;

/** Campanha recusada na homologação. Não fala de mensagem nenhuma. */
export const TIPO_HOMOLOGACAO = 5000;

/**
 * Os rótulos do próprio Dizparos, em português, como estão na documentação
 * deles.
 *
 * Isto **não** é um segundo vocabulário inventado aqui: é a tabela deles. O
 * `type_description` que chega no corpo vem em inglês (`delivered`,
 * `blacklist`), e o painel do cliente mostra o português — traduzir para
 * palavras nossas é que criaria a divergência.
 */
const ROTULO_POR_TIPO: Record<number, string> = {
  2000: "Tentando enviar",
  2001: "Enviado",
  2002: "Entregue",
  2003: "Não entregue",
  2004: "Rejeitado no broker",
  1000: "Código inválido",
  1001: "ANATEL inválida",
  1002: "Telefone duplicado",
  1003: "Não perturbe",
  1004: "Lista negra",
  1005: "Mensagem inválida",
  1006: "Rejeitado pelo provedor",
  [TIPO_RESPOSTA]: "Resposta",
  [TIPO_HOMOLOGACAO]: "Rejeitado por homologação"
};

/** Como a nossa escala é escrita na tela. */
const ROTULO_POR_STATUS: Record<StatusDeSms, string> = {
  aceito: "Aceito pelo provedor",
  enviando: "Tentando enviar",
  enviado: "Enviado",
  entregue: "Entregue",
  nao_entregue: "Não entregue",
  rejeitado: "Rejeitado"
};

export const statusDoTipo = (tipo: unknown): StatusDeSms | null => {
  const n = Number(tipo);
  return Number.isFinite(n) ? STATUS_POR_TIPO[n] ?? null : null;
};

export const ehResposta = (tipo: unknown): boolean =>
  Number(tipo) === TIPO_RESPOSTA;

export const ehHomologacao = (tipo: unknown): boolean =>
  Number(tipo) === TIPO_HOMOLOGACAO;

/**
 * O rótulo do evento. Cai no `type_description` cru quando o tipo é novo —
 * um provedor pode acrescentar códigos, e "5001" na tela diz menos do que a
 * palavra que ele mesmo mandou.
 */
export const rotuloDoTipo = (tipo: unknown, cru?: string | null): string => {
  const n = Number(tipo);
  if (Number.isFinite(n) && ROTULO_POR_TIPO[n]) return ROTULO_POR_TIPO[n];
  return (cru || "").trim() || `tipo ${tipo}`;
};

export const rotuloDoStatus = (status: StatusDeSms): string =>
  ROTULO_POR_STATUS[status] || status;

export const ehFalhaDeSms = (status: StatusDeSms): boolean =>
  status === "nao_entregue" || status === "rejeitado";

/** Quanto o status avançou. Falha fica de fora: ela não é um degrau. */
const ORDEM: Record<string, number> = {
  aceito: 0,
  enviando: 1,
  enviado: 2,
  entregue: 3
};

/**
 * Decide se um status que chegou pelo webhook deve substituir o que está
 * gravado. **É a irmã de `deveAplicarAck`, e existe pelos mesmos dois
 * motivos.**
 *
 * 1. **Falha vence qualquer progresso.** Ela chega DEPOIS do "enviado" — o
 *    provedor aceita, avisa que enviou, e só então a operadora recusa. Um
 *    `novo > atual` puro descartaria toda recusa em silêncio, que foi
 *    exatamente o defeito de 2026-08-17 nos quatro webhooks de WhatsApp.
 * 2. **Falha é terminal.** A própria documentação do Dizparos diz que webhook
 *    com falha é **reprocessado até 3 vezes, com 5 minutos de intervalo** —
 *    ou seja, o mesmo evento volta, e eventos antigos podem chegar depois dos
 *    novos. Sem esta regra, um `2001 enviado` atrasado apagaria o vermelho de
 *    uma mensagem que a operadora recusou.
 *
 * De quebra, ela torna o webhook **idempotente por construção**: reaplicar o
 * mesmo evento não muda nada, e a ordem de chegada deixa de importar.
 */
export const deveAplicarStatusDeSms = (
  atual: StatusDeSms,
  novo: StatusDeSms
): boolean => {
  if (ehFalhaDeSms(novo)) return !ehFalhaDeSms(atual);
  if (ehFalhaDeSms(atual)) return false;
  return (ORDEM[novo] ?? 0) > (ORDEM[atual] ?? 0);
};

export const resultadoDoStatus = (status: StatusDeSms): ResultadoDeSms => {
  if (status === "entregue") return "entregue";
  if (ehFalhaDeSms(status)) return "falhou";
  return "andamento";
};

/**
 * O mesmo veredito, mas sobre a palavra CRUA de um provedor que responde em
 * texto — hoje a Comtele (`Delivered`, `Rejected`).
 *
 * Ela morava em JavaScript dentro da tela. Trazida para cá porque a aba
 * Entregas passou a ter DUAS fontes (o relatório do provedor e a nossa
 * tabela), e a cor tem de sair do mesmo lugar nas duas.
 *
 * ## A recusa é conferida PRIMEIRO, e isso não é ordem indiferente
 *
 * `Não entregue` contém `entregue`, e `Undelivered` contém `deliver`. Com a
 * pergunta na ordem natural — deu certo? senão, falhou? — os dois seriam
 * pintados de VERDE, e a tela afirmaria entrega justamente onde não houve.
 * Um teste pegou isto antes de subir; a régua que estava na tela tinha o
 * defeito.
 */
export const resultadoDoStatusCru = (texto?: string | null): ResultadoDeSms => {
  const s = String(texto || "");
  if (/reject|fail|error|undeliver|recusad|n[ãa]o.entregue/i.test(s)) {
    return "falhou";
  }
  if (/deliver|entregue/i.test(s)) return "entregue";
  return "andamento";
};
