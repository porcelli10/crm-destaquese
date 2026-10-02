import { FindOptions } from "sequelize/types";
import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import ShowTicketService from "../TicketServices/ShowTicketService";
import Queue from "../../models/Queue";
import User from "../../models/User";
import MessageReaction from "../../models/MessageReaction";

/**
 * Até onde "saltar até uma mensagem" carrega de uma vez. A busca da conversa
 * leva a pessoa a uma mensagem antiga, e a lista só sabe crescer a partir da
 * mais nova: para a mensagem aparecer é preciso trazer tudo entre ela e o fim.
 * Acima disto a resposta seria pesada demais — a tela avisa e a pessoa rola.
 */
export const LIMITE_DO_SALTO = 2000;

interface Request {
  ticketId: string;
  companyId: number;
  pageNumber?: string;
  queues?: number[];
  /**
   * Traz a conversa DO FIM até esta mensagem (mais uma página antes dela), em
   * vez de uma página só. É o que a busca usa para mostrar o acerto.
   */
  ate?: string;
  /**
   * Quantas mensagens saltar, em vez de `(página - 1) * 20`. Depois de um
   * `ate`, a lista já tem mais que 20 por página e a próxima página de
   * mensagens antigas começa em outro lugar.
   */
  offset?: number;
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
  queues = [],
  ate,
  offset: offsetPedido
}: Request): Promise<Response> => {
  const ticket = await ShowTicketService(ticketId, companyId);

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  // await setMessagesAsRead(ticket);
  let limit = 20;
  let offset = limit * (+pageNumber - 1);

  // Só um inteiro >= 0 vale; qualquer outra coisa cai na página pedida.
  if (Number.isInteger(offsetPedido) && offsetPedido >= 0) {
    offset = offsetPedido;
  }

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

  /*
   * Saltar até uma mensagem (a busca da conversa): conta quantas são MAIS
   * NOVAS que ela, com o mesmo filtro de fila, e traz do fim até ela mais uma
   * página de contexto. O `companyId` e o `ticketId` entram na busca da própria
   * mensagem — um id de outra conversa não existe aqui.
   */
  if (ate) {
    const alvo = await Message.findOne({
      where: { ...(options.where as any), id: ate },
      attributes: ["id", "createdAt"]
    });

    if (!alvo) throw new AppError("ERR_NO_MESSAGE_FOUND", 404);

    const maisNovas = await Message.count({
      where: {
        ...(options.where as any),
        createdAt: { [Op.gt]: alvo.createdAt }
      }
    });

    if (maisNovas + 1 > LIMITE_DO_SALTO) {
      throw new AppError("ERR_MESSAGE_TOO_OLD", 400);
    }

    limit = maisNovas + 1 + 20;
    offset = 0;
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
