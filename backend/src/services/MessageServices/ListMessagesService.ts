import { FindOptions } from "sequelize/types";
import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import ShowTicketService from "../TicketServices/ShowTicketService";
import Queue from "../../models/Queue";
import User from "../../models/User";
import MessageReaction from "../../models/MessageReaction";

interface Request {
  ticketId: string;
  companyId: number;
  pageNumber?: string;
  queues?: number[];
}

interface Response {
  messages: Message[];
  ticket: Ticket;
  count: number;
  hasMore: boolean;
}

const ListMessagesService = async ({
  pageNumber = "1",
  ticketId,
  companyId,
  queues = []
}: Request): Promise<Response> => {
  const ticket = await ShowTicketService(ticketId, companyId);

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  // await setMessagesAsRead(ticket);
  const limit = 20;
  const offset = limit * (+pageNumber - 1);

  const options: FindOptions = {
    where: {
      ticketId,
      companyId
    }
  };

  if (queues.length > 0) {
    options.where["queueId"] = {
      [Op.or]: {
        [Op.in]: queues,
        [Op.eq]: null
      }
    };
  }

  const { count, rows: messages } = await Message.findAndCountAll({
    ...options,
    limit,
    include: [
      "contact",
      {
        model: Message,
        as: "quotedMsg",
        include: ["contact"]
      },
      {
        model: Queue,
        as: "queue"
      },
      {
        // Só o nome: a conversa precisa dizer QUEM respondeu, e nada mais do
        // usuário tem por que trafegar junto de cada mensagem.
        model: User,
        as: "user",
        attributes: ["id", "name"]
      }
    ],
    offset,
    order: [["createdAt", "DESC"]]
  });

  /*
   * As reações vêm numa consulta À PARTE, e isso não é organização de código.
   *
   * `MessageReaction` é um `hasMany`: num `include` junto do `limit` acima, o
   * limite cairia sobre as LINHAS DO JOIN e não sobre as mensagens — a página
   * de 20 viraria menos de 20 assim que alguém reagisse, e o `hasMore` passaria
   * a mentir. É exatamente o defeito que a lista de atendimentos teve com as
   * etiquetas em 2026-08-26, quando 127 atendimentos paravam em 46.
   *
   * São no máximo 20 ids por página, e a maioria das conversas não tem reação
   * nenhuma — por isso a consulta só acontece quando há mensagem para casar.
   */
  const ids = messages.map(m => m.id);

  if (ids.length > 0) {
    const reacoes = await MessageReaction.findAll({
      where: { messageId: { [Op.in]: ids } },
      attributes: ["id", "messageId", "emoji", "fromMe"]
    });

    const porMensagem = new Map<string, any[]>();
    reacoes.forEach(r => {
      const lista = porMensagem.get(r.messageId) || [];
      lista.push(r);
      porMensagem.set(r.messageId, lista);
    });

    // Campo de RESPOSTA calculado, como o `lastInboundAt` do card e o
    // `jaExistia` do botão Novo — não é coluna de `Messages`.
    messages.forEach(m =>
      (m as any).setDataValue("reactions", porMensagem.get(m.id) || [])
    );
  }

  const hasMore = count > offset + messages.length;

  return {
    messages: messages.reverse(),
    ticket,
    count,
    hasMore
  };
};

export default ListMessagesService;
