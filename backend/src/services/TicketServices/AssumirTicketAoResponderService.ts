import Ticket from "../../models/Ticket";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import UpdateTicketService from "./UpdateTicketService";
import { travaDoDonoLigada } from "./TravaDeDonoDoTicketService";
import { ehParticipante } from "./EhParticipanteDoTicket";
import { logger } from "../../utils/logger";

/**
 * Chave por empresa. Vazia ou "enabled" = ligado (padrão desde 2026-10-17);
 * só "disabled" desliga.
 */
export const CHAVE_ASSUMIR_AO_RESPONDER = "assumirAoResponder";

/**
 * Quem responde pelo painel ASSUME o atendimento: o ticket sai de `pending`
 * (aba **FixIA**) e vai para `open` (aba **Equipe**), com o atendente
 * vinculado.
 *
 * ## Por que isso não acontecia sozinho
 *
 * `MessageController.store` nunca mexeu em status. O ticket só virava `open`
 * pelo botão **Aceitar** — e numa operação em que o agente de IA atende
 * primeiro, ninguém aperta Aceitar: a pessoa simplesmente responde. Medido na
 * IBTECH (empresa 9) em 2026-08-19: **643 tickets em `pending` e nenhum em
 * `open`**, sendo que nos últimos 7 dias 744 mensagens tinham saído com
 * autoria de pessoa. As duas abas existem para separar quem está tocando a
 * conversa, e estavam mostrando a mesma coisa.
 *
 * ## Passa pelo `UpdateTicketService`, nunca por um `update` próprio
 *
 * É ele que emite o `delete` da sala antiga e o `update` da nova — o que move
 * o card de aba na tela de todo mundo — e é ele que dispara
 * `ticket.accepted`, o evento que **pausa o agente de IA**. Um `ticket.update`
 * cru aqui mudaria o status no banco e deixaria o agente respondendo por cima
 * do atendente, que é justamente o que assumir o atendimento deveria impedir.
 *
 * ## Detalhes que não são preferência
 *
 * - **Só de `pending` para `open`.** Ticket já aberto não é tocado: responder
 *   num atendimento que é seu não deve reatribuí-lo a quem digitou, e ticket
 *   `closed` que recebe mensagem é outro fluxo (reabertura), com regra própria.
 * - **Depois do envio, não antes.** Se a Meta recusa (janela de 24h fechada),
 *   `SendWhatsAppMessage` lança e não se chega aqui: um ticket não muda de aba
 *   por causa de uma resposta que o cliente nunca recebeu.
 * - **Best-effort.** Falhar aqui não pode derrubar o `POST /messages/:id` — a
 *   mensagem já saiu, e devolver erro faria o painel dizer que o envio falhou.
 *   Vai para o log como WARN.
 * - **É por empresa.** Nasceu desligada (2026-08-19) pelo receio de que o eco
 *   do celular caísse aqui — mas este serviço só roda no `POST /messages/:id`
 *   do painel (isAuth), nunca no eco da Coexistência, que tem caminho próprio
 *   (`AcceptTicketFromPhoneReply`). Por isso passou a nascer LIGADA em
 *   2026-10-17; "disabled" explícito desliga.
 */
const AssumirTicketAoResponderService = async (
  ticket: Ticket,
  userId: number,
  companyId: number
): Promise<void> => {
  /*
   * 2026-10-17 (decisão do Fabio): vale TAMBÉM para o ticket `open` SEM dono
   * — o estado em que o agente de IA atende. O campo de resposta libera em
   * `open`, então a pessoa respondia sem assumir: 483 atendimentos em 7 dias
   * com resposta de atendente e nenhum dono (sem foto no card, sem "aceito"
   * na linha do tempo, fora do relatório por atendente). Ticket `open` que JÁ
   * tem dono continua intocado: responder na conversa de um colega não a
   * reatribui.
   */
  const semDono = ticket.status === "open" && !ticket.userId;
  if (ticket.status !== "pending" && !semDono) return;
  if (!userId) return;
  // 2026-12-03: pendente que JÁ tem dono (rateio, aceite em nome de alguém)
  // não é tomado por quem responder — responder não puxa conversa de colega.
  const deOutro = ticket.userId && Number(ticket.userId) !== Number(userId);
  try {
    if (deOutro && (await travaDoDonoLigada(companyId))) return;
    // O participante (2026-12-04) responde sem tomar o atendimento do dono.
    if (deOutro && (await ehParticipante(ticket.id, userId))) return;
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_ASSUMIR_AO_RESPONDER
    });
    // 2026-10-17: LIGADO por padrão (decisão do Fabio). Nenhuma das 74
    // empresas tinha a chave gravada; "disabled" explícito continua desligando.
    if (setting?.value === "disabled") return;
    await UpdateTicketService({
      ticketData: { status: "open", userId },
      ticketId: ticket.id,
      companyId,
      actionUserId: String(userId)
    });

    logger.info(
      `[assumirAoResponder] ticket ${ticket.id} assumido pelo usuário ${userId} (empresa ${companyId})`
    );
  } catch (erro: any) {
    logger.warn(
      `[assumirAoResponder] falhou no ticket ${ticket.id}: ${erro?.message}`
    );
  }
};

export default AssumirTicketAoResponderService;
