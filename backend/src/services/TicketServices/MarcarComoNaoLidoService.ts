import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Message from "../../models/Message";
import EmitTicketUpdate from "./EmitTicketUpdate";

interface Request {
  ticketId: number | string;
  companyId: number;
}

/**
 * Devolve o atendimento à lista como NÃO LIDO.
 *
 * Serve para quem abriu a conversa, leu, e não pode tratar agora: sem isto o
 * contador some no instante em que a conversa é aberta (`GET /messages` chama
 * `SetTicketMessagesAsRead`), e o atendimento se perde no meio da lista.
 *
 * O `companyId` entra na BUSCA, não numa conferência depois: sem ele um id
 * solto mexeria no atendimento de outro cliente do CRM.
 */
const MarcarComoNaoLidoService = async ({
  ticketId,
  companyId
}: Request): Promise<Ticket> => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId }
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  /*
   * Quantas mensagens do cliente vieram DEPOIS da última resposta nossa — é o
   * que o contador significa na lista, e é o número que estava lá antes de
   * alguém abrir a conversa.
   *
   * Recontar em vez de cravar 1: numa conversa em que o cliente mandou seis
   * mensagens seguidas, "1" faria o atendente achar que perdeu só a última.
   */
  const ultimaNossa = await Message.findOne({
    where: { ticketId: ticket.id, fromMe: true },
    order: [["createdAt", "DESC"]],
    attributes: ["createdAt"]
  });

  const naoLidas = await Message.count({
    where: {
      ticketId: ticket.id,
      fromMe: false,
      ...(ultimaNossa
        ? { createdAt: { [Op.gt]: ultimaNossa.createdAt } }
        : {})
    }
  });

  await ticket.update({
    // Pelo menos 1: a intenção de quem clicou é ver o atendimento marcado, e
    // um zero devolveria a lista exatamente como estava — o botão pareceria
    // não ter funcionado.
    unreadMessages: Math.max(naoLidas, 1)
  });

  /*
   * `Messages.read` NÃO é tocado, de propósito. Aquela coluna alimenta o
   * `chatModify({ markRead })` do Baileys — ela diz ao WhatsApp do CLIENTE que
   * a mensagem foi vista. Desmarcá-la aqui tentaria "des-ler" no aparelho dele,
   * que não é o que se quer: o não lido é um lembrete NOSSO, interno.
   */

  await EmitTicketUpdate(ticket.id, companyId);

  return ticket;
};

export default MarcarComoNaoLidoService;
