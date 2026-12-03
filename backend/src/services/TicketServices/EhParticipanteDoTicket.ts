import { Op } from "sequelize";
import TicketParticipant from "../../models/TicketParticipant";
import { logger } from "../../utils/logger";

/**
 * O usuário participa do atendimento? Arquivo à parte, só com o model: as
 * travas de envio e o "responder assume" perguntam isto, e importar o serviço
 * completo arrastaria o socket (e o `config/auth`, que lança sem JWT_SECRET).
 *
 * Nunca lança: na dúvida, não participa.
 */
export const ehParticipante = async (
  ticketId: number | string,
  userId: number | string
): Promise<boolean> => {
  try {
    const n = await TicketParticipant.count({
      where: { ticketId: Number(ticketId), userId: Number(userId) }
    });
    return n > 0;
  } catch (err: any) {
    logger.warn(`[participantes] falha ao conferir ticket ${ticketId}: ${err?.message}`);
    return false;
  }
};

export default ehParticipante;

/** Ids dos participantes de um atendimento. */
export const idsDosParticipantes = async (ticketId: number): Promise<number[]> => {
  const linhas = await TicketParticipant.findAll({
    where: { ticketId },
    attributes: ["userId"]
  });
  return linhas.map(l => Number(l.userId));
};

/** Dos ids pedidos, em quais o usuário participa (para marcar o card da lista). */
export const ticketsEmQueParticipa = async (
  userId: number,
  ticketIds: number[]
): Promise<Set<number>> => {
  if (!ticketIds.length) return new Set();
  const linhas = await TicketParticipant.findAll({
    where: { userId, ticketId: { [Op.in]: ticketIds } },
    attributes: ["ticketId"]
  });
  return new Set(linhas.map(l => Number(l.ticketId)));
};
