import { proto, WASocket } from "baileys";
// import cacheLayer from "../libs/cache";
import { getIO } from "../libs/socket";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";
import GetTicketWbot from "./GetTicketWbot";

const SetTicketMessagesAsRead = async (ticket: Ticket): Promise<void> => {
  /*
   * `silent`: LER não é atualizar a conversa. A lista de atendimentos e o
   * Kanban ordenam por `updatedAt`, e sem isto abrir uma conversa a fazia
   * pular para o topo — no Kanban, o card subia para a primeira posição só
   * por alguém ter aberto e fechado. Medido em 2026-09-24: 152 de 153 saltos
   * de `updatedAt` sem mensagem nova nem evento nas 4h anteriores terminavam
   * com o contador zerado.
   */
  await ticket.update({ unreadMessages: 0 }, { silent: true });
  // await cacheLayer.set(`contacts:${ticket.contactId}:unreads`, "0");

  try {
    const wbot = await GetTicketWbot(ticket);

    /*
     * `companyId` no filtro: o único índice de Messages é
     * (companyId, ticketId). Só com `ticketId` o Postgres percorria o índice
     * INTEIRO — medido em 2026-10-03 com 3,9 milhões de mensagens: 16 ms e
     * 5.282 páginas lidas, a cada conversa aberta e a cada envio.
     *
     * `limit: 1`: só a mais recente é usada, e cada linha traz o `dataJson`.
     */
    const getJsonMessage = await Message.findAll({
      where: {
        companyId: ticket.companyId,
        ticketId: ticket.id,
        fromMe: false,
        read: false
      },
      order: [["createdAt", "DESC"]],
      limit: 1
    });

    if (getJsonMessage.length > 0) {
      const lastMessages: proto.IWebMessageInfo = JSON.parse(
        JSON.stringify(getJsonMessage[0].dataJson)
      );

      if (lastMessages.key && lastMessages.key.fromMe === false) {
        await (wbot as WASocket).chatModify(
          { markRead: true, lastMessages: [lastMessages] },
          `${ticket.contact.number}@${
            ticket.isGroup ? "g.us" : "s.whatsapp.net"
          }`
        );
      }
    }

    await Message.update(
      { read: true },
      {
        where: {
          companyId: ticket.companyId,
          ticketId: ticket.id,
          read: false
        }
      }
    );
  } catch (err) {
    logger.warn(
      `Could not mark messages as read. Maybe whatsapp session disconnected? Err: ${err}`
    );
  }

  const io = getIO();
  io.to(`company-${ticket.companyId}-mainchannel`).emit(`company-${ticket.companyId}-ticket`, {
    action: "updateUnread",
    ticketId: ticket.id
  });
};

export default SetTicketMessagesAsRead;
