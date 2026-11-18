import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import EmitTicketUpdate from "./EmitTicketUpdate";

/**
 * "Marcar como lida" (menu ⋮): li e não preciso responder agora. Zera o
 * contador E desliga o relógio do "visualizou e não respondeu", para o badge
 * não voltar sozinho daqui a 10 minutos.
 *
 * Não toca em `Messages.read` (que fala com o aparelho do cliente no Baileys)
 * nem em `updatedAt`.
 */
const MarcarComoLidaService = async ({
  ticketId,
  companyId
}: {
  ticketId: number | string;
  companyId: number;
}): Promise<Ticket> => {
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  await ticket.update({ unreadMessages: 0, viewedAt: null }, { silent: true });
  await EmitTicketUpdate(ticket.id, companyId);
  return ticket;
};

export default MarcarComoLidaService;
