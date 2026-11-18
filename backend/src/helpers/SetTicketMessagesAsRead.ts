import { proto, WASocket } from "baileys";
// import cacheLayer from "../libs/cache";
import { getIO } from "../libs/socket";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";
import { getWbot } from "../libs/wbot";

const SetTicketMessagesAsRead = async (ticket: Ticket): Promise<void> => {
  /*
   * `silent`: LER não é atualizar a conversa. A lista de atendimentos e o
   * Kanban ordenam por `updatedAt`, e sem isto abrir uma conversa a fazia
   * pular para o topo — no Kanban, o card subia para a primeira posição só
   * por alguém ter aberto e fechado. Medido em 2026-09-24: 152 de 153 saltos
   * de `updatedAt` sem mensagem nova nem evento nas 4h anteriores terminavam
   * com o contador zerado.
   */
  /*
   * `viewedAt`: abrir a conversa com o cliente esperando (a última mensagem é
   * DELE) liga o relógio do "visualizou e não respondeu" — passado o prazo, o
   * badge de não lida volta. Com a última fala nossa não há o que esperar.
   *
   * O relógio só LIGA quando o contador estava aceso: esta função roda também
   * ao carregar a página 2 da conversa e a cada envio, e religar ali desfaria o
   * "Marcar como lida" (que zera o contador e desliga o relógio).
   */
  const campos: Record<string, any> = { unreadMessages: 0 };
  if (ticket.lastMessageFromMe !== false) {
    campos.viewedAt = null;
  } else if (Number(ticket.unreadMessages) > 0) {
    campos.viewedAt = new Date();
  }
  await ticket.update(
    campos,
    { silent: true }
  );
  // await cacheLayer.set(`contacts:${ticket.contactId}:unreads`, "0");

  /*
   * Só existe sessão Baileys nas conexões Baileys — e nesta operação não há
   * nenhuma. Antes, o `GetTicketWbot` lançava "ERR_WAPP_NOT_INITIALIZED" em
   * todo atendimento oficial, Instagram ou uazapi, o `catch` engolia, e o
   * `Message.update` lá embaixo nunca rodava: `Messages.read` ficava `false`
   * para sempre (406 avisos em 2h30, medido em 2026-10-30). Também NÃO se
   * passa mais pelo `GetTicketWbot` com ticket sem conexão: ele gravava a
   * conexão padrão do usuário no ticket, um efeito colateral de abrir a
   * conversa.
   */
  let wbot: WASocket | null = null;
  if (ticket.whatsappId) {
    try {
      wbot = getWbot(ticket.whatsappId);
    } catch {
      wbot = null;
    }
  }

  try {
    /*
     * `companyId` no filtro: o único índice de Messages é
     * (companyId, ticketId). Só com `ticketId` o Postgres percorria o índice
     * INTEIRO — medido em 2026-10-03 com 3,9 milhões de mensagens: 16 ms e
     * 5.282 páginas lidas, a cada conversa aberta e a cada envio.
     *
     * `limit: 1`: só a mais recente é usada, e cada linha traz o `dataJson`.
     */
    const getJsonMessage = wbot
      ? await Message.findAll({
          where: {
            companyId: ticket.companyId,
            ticketId: ticket.id,
            fromMe: false,
            read: false
          },
          order: [["createdAt", "DESC"]],
          limit: 1
        })
      : [];

    if (wbot && getJsonMessage.length > 0) {
      const lastMessages: proto.IWebMessageInfo = JSON.parse(
        JSON.stringify(getJsonMessage[0].dataJson)
      );

      if (lastMessages.key && lastMessages.key.fromMe === false) {
        await wbot.chatModify(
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
        },
        // `silent`: a mensagem importada tem `updatedAt` retrodatado de
        // propósito, e marcar como lida não é editar a mensagem.
        silent: true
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
