import Ticket from "../../models/Ticket";
import TicketNote from "../../models/TicketNote";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import AvisarNoPainelService from "../TicketServices/AvisarNoPainelService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import { idsDosParticipantes } from "../TicketServices/EhParticipanteDoTicket";
import {
  CHAVE_NOTA_INTERNA,
  destinatariosDaNota,
  ligado,
  tituloDoAvisoDaNota
} from "../../helpers/colaboracaoNoAtendimento";

/**
 * A nota interna (2026-12-04) aparece na conversa de quem está com ela aberta
 * e avisa o dono e os participantes — a "mensagem oculta" do supervisor para
 * o vendedor. A nota NUNCA passa por envio nenhum: mora em `TicketNotes`, não
 * em `Messages`, e por isso não chega ao cliente, ao agente de IA, ao
 * relatório nem à prévia do card.
 *
 * Nunca lança: a nota já foi gravada, e um erro ao AVISAR não a desfaz.
 */
export const emitirNota = (
  companyId: number,
  ticketId: number,
  payload: { action: "create" | "delete"; note?: any; id?: number }
): void => {
  try {
    getIO()
      .to(`${ticketId}`)
      .emit(`company-${companyId}-ticketNote`, { ...payload, ticketId });
  } catch (err: any) {
    logger.debug(`[notaInterna] sem socket: ${err?.message}`);
  }
};

const AvisarNotaInternaService = async (
  nota: TicketNote,
  companyId: number,
  autorId: number,
  autorNome: string | null
): Promise<void> => {
  try {
    emitirNota(companyId, nota.ticketId, { action: "create", note: nota });

    const setting = await ListSettingsServiceOne({ companyId, key: CHAVE_NOTA_INTERNA });
    if (!ligado(setting?.value)) return;

    const ticket = await Ticket.findOne({
      where: { id: nota.ticketId, companyId },
      attributes: ["id", "userId"]
    });
    if (!ticket) return;

    const participantes = await idsDosParticipantes(ticket.id);
    const userIds = destinatariosDaNota(ticket.userId, participantes, autorId);
    if (!userIds.length) return;

    /*
     * A nota acende o badge de não lida do atendimento (2026-12-04, Fabio),
     * como uma mensagem do cliente: quem vê a lista sabe que há algo para ler.
     * Abrir a conversa zera, como sempre. Só quando há alguém além do autor
     * para avisar — nota para si mesmo não vira pendência. `silent`: o card
     * não pula de posição na lista por causa de uma nota.
     */
    await Ticket.increment("unreadMessages", {
      by: 1,
      where: { id: ticket.id, companyId },
      silent: true
    });
    await EmitTicketUpdate(ticket.id, companyId);

    await AvisarNoPainelService({
      ticketId: ticket.id,
      companyId,
      userIds,
      mensagem: tituloDoAvisoDaNota(autorNome, nota.note),
      automacao: "nota interna",
      actionUserId: autorId
    });
  } catch (err: any) {
    logger.warn(`[notaInterna] falha ao avisar a nota ${nota?.id}: ${err?.message}`);
  }
};

export default AvisarNotaInternaService;
