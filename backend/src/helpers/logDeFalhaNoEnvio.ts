import { logger } from "../utils/logger";

/**
 * O que o ticket precisa ter para a linha do log ser útil. Aceita o model
 * inteiro, mas não o exige — o helper não deve arrastar o Sequelize para
 * quem só quer escrever uma linha.
 */
export interface TicketDoLog {
  id?: number | null;
  companyId?: number | null;
  whatsappId?: number | null;
}

/**
 * Teto do payload da Meta na linha. Ela traz `message` e `code` no COMEÇO do
 * objeto, então o corte cai depois do que responde a pergunta. Não é palpite:
 * o log do ramo `unsupported` já foi cortado exatamente em cima da resposta
 * que ele existia para dar, porque lá os campos que importam ficam no fim.
 */
const LIMITE_DO_PAYLOAD = 800;

const paraTexto = (payload: any): string => {
  if (typeof payload === "string") return payload;
  try {
    return JSON.stringify(payload);
  } catch {
    // Erro de axios traz referência circular. Melhor a mensagem que nada.
    return String(payload?.message || payload);
  }
};

/**
 * Uma linha, COM IDENTIDADE, para a falha de envio de qualquer canal.
 *
 * Até 2026-09-03 os doze senders faziam `console.log("<Sender> error:",
 * payload)` — sem empresa, sem ticket e sem conexão. Numa base multi-tenant
 * isso torna o log inútil justamente quando ele é a ÚNICA prova do que
 * aconteceu: o sender lança ANTES do `CreateMessageService`, então a mensagem
 * recusada não vira linha, não vira `Messages.failureReason` e não aparece em
 * relatório nenhum.
 *
 * Medido no dia em que isto foi escrito: **92 recusas `(#131000) Something
 * went wrong` em 30 minutos**, ~21% dos envios feitos pelo CRM naquela janela
 * — e não houve como dizer de qual das 30 conexões elas eram. Correlacionar
 * por fora não fechou: `Contacts.updatedAt` (que o caminho do agente regrava a
 * cada envio) e `Tickets.updatedAt` (que o caminho do painel toca no
 * `SetTicketMessagesAsRead`) ficaram os DOIS sem movimento no instante das
 * falhas capturadas ao vivo.
 *
 * `console.log` também não carimba HORA — o pino carimba. Sem isso era preciso
 * `docker service logs --timestamps` para saber quando cada recusa aconteceu,
 * e o objeto multilinha que ele imprime ainda quebrava a linha em cinco,
 * inutilizando o `grep`.
 *
 * **O número do contato fica de fora de propósito.** É dado pessoal, e o log
 * do container mora em disco, sem prazo, ao alcance de quem tem a VPS. Quem
 * precisa do número tem o ticket — e é para isso que o id dele está aqui.
 */
export const logDeFalhaNoEnvio = (
  sender: string,
  ticket: TicketDoLog | null | undefined,
  err: any
): void => {
  const payload = paraTexto(err?.response?.data || err?.message || err);

  logger.error(
    `${sender} error (empresa ${ticket?.companyId ?? "?"}, ` +
      `ticket ${ticket?.id ?? "?"}, conexão ${ticket?.whatsappId ?? "?"}): ` +
      payload.slice(0, LIMITE_DO_PAYLOAD)
  );
};
