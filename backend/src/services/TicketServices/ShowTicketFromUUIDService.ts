import Ticket from "../../models/Ticket";
import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import User from "../../models/User";
import Queue from "../../models/Queue";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";

const ShowTicketUUIDService = async (uuid: string): Promise<Ticket> => {
  const ticket = await Ticket.findOne({
    where: {
      uuid
    },
    include: [
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number", "email", "profilePicUrl"],
        include: ["extraInfo"]
      },
      {
        model: User,
        as: "user",
        attributes: ["id", "name", "profilePicUrl"]
      },
      {
        model: Queue,
        as: "queue",
        attributes: ["id", "name", "color"]
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        // "channel" é usado no front para exibir o contador da janela de 24h
        // (só no canal official). Campos sensíveis (token) continuam fora.
        attributes: ["name", "channel"]
      },
      {
        model: Tag,
        as: "tags",
        attributes: ["id", "name", "color"]
      }
    ]
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  // Horário da última mensagem RECEBIDA do cliente (fromMe = false). É o marco
  // que reinicia a janela de conversação de 24h do WhatsApp. Enviado ao front
  // como base do contador. Consulta barata (índice por ticketId).
  const lastInbound = await Message.findOne({
    where: { ticketId: ticket.id, fromMe: false },
    order: [["createdAt", "DESC"]],
    attributes: ["createdAt"]
  });
  (ticket as any).setDataValue(
    "lastInboundAt",
    lastInbound ? lastInbound.createdAt : null
  );

  return ticket;
};

export default ShowTicketUUIDService;
