import Ticket from "../../models/Ticket";
import UpdateTicketService from "./UpdateTicketService";
import { logger } from "../../utils/logger";

/**
 * Quem dispara um message template pelo painel ASSUME o atendimento: ele sai
 * de `pending` (aba **FixIA**) e vai para `open` (aba **Equipe**), com o
 * atendente vinculado.
 *
 * ## Por que precisa existir
 *
 * `POST /official-templates/send-to` cria contato e ticket quando não existem
 * — é o único caminho que inicia conversa com a janela de 24h fechada. O
 * ticket nasce em `pending` e sem atendente, então quem acabou de escrever
 * para o cliente caía numa conversa em modo leitura, sem poder digitar até
 * clicar em **Aceitar**. Mandar a primeira mensagem já é assumir.
 *
 * ## Passa pelo `UpdateTicketService`, nunca por um `update` próprio
 *
 * É ele que emite o `delete` da sala antiga e o `update` da nova — o que move
 * o card de aba na tela de todo mundo — e é ele que dispara `ticket.accepted`,
 * o evento que **pausa o agente de IA**. Um `ticket.update` cru mudaria o
 * status no banco e deixaria o robô respondendo por cima de quem acabou de
 * abrir a conversa, que é o oposto do que assumir significa.
 *
 * ## Aqui é incondicional, e o `assumirAoResponder` não vale
 *
 * Aquele ajuste por empresa (ver [[AssumirTicketAoResponderService]]) existe
 * porque "responder" é ambíguo: nas empresas em que o dono responde pelo
 * celular, o eco da Coexistência chega como autoria de pessoa sem ninguém ter
 * tocado no painel. Disparar um template não tem essa ambiguidade — é alguém
 * escolhendo conexão, destinatário e template e clicando em Enviar. Atrás
 * daquele ajuste, isto não faria nada em 15 das 16 empresas.
 *
 * ## Detalhes que não são preferência
 *
 * - **Só de `pending` para `open`.** Atendimento que já é de outra pessoa não
 *   é roubado por quem mandou um template.
 * - **Depois do envio, não antes.** Recusa da Meta lança em
 *   `sendTemplateByChannel` e não se chega aqui: o ticket não muda de aba por
 *   uma mensagem que o cliente nunca recebeu.
 * - **Best-effort.** O template já saiu; devolver erro faria o painel dizer
 *   que o envio falhou, e o atendente reenviaria uma mensagem que o cliente já
 *   recebeu. Vai para o log como WARN.
 * - **A API externa (`sendExternal`) não chama isto.** Lá quem autentica é o
 *   token da conexão, não uma pessoa: não há atendente para vincular, e
 *   inventar um poria a conversa na aba Equipe sem ninguém tocando nela.
 */
const AssumirTicketAoEnviarTemplateService = async (
  ticket: Ticket,
  actionUserId: string | number | null | undefined,
  companyId: number
): Promise<void> => {
  // 2026-10-17: também o `open` sem dono — mesma régua de `AssumirTicketAoResponderService`.
  if (ticket.status !== "pending" && !(ticket.status === "open" && !ticket.userId)) return;
  if (!actionUserId) return;

  const userId = Number(actionUserId);
  if (Number.isNaN(userId)) return;

  try {
    await UpdateTicketService({
      ticketData: { status: "open", userId },
      ticketId: ticket.id,
      companyId,
      actionUserId: String(actionUserId)
    });

    logger.info(
      `[assumirAoEnviarTemplate] ticket ${ticket.id} assumido pelo usuário ${userId} (empresa ${companyId})`
    );
  } catch (erro: any) {
    logger.warn(
      `[assumirAoEnviarTemplate] falhou no ticket ${ticket.id}: ${erro?.message}`
    );
  }
};

export default AssumirTicketAoEnviarTemplateService;
