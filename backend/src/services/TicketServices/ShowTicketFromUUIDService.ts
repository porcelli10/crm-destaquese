import { entradaQueAbreJanela } from "../../helpers/janelaDeConversa";
import Ticket from "../../models/Ticket";
import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import User from "../../models/User";
import Queue from "../../models/Queue";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";

/**
 * O formato de um UUID v4. `Tickets.uuid` é coluna `uuid` no Postgres, e
 * qualquer texto fora do formato faz o driver derrubar a requisição com
 * `invalid input syntax for type uuid` — um 500 com pilha no log, quando a
 * resposta certa é "não existe".
 *
 * Não é hipótese: em 2026-08-25 o log de produção tinha **21 ocorrências em
 * 20 minutos** de `uuid = "undefined"`, vindas da tela de celular (ver
 * `context/Tickets/TicketsContext`). A causa foi corrigida lá; esta guarda
 * existe para que a PRÓXIMA — um link velho, um uuid digitado errado — vire
 * 404 em vez de erro de banco.
 */
const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ShowTicketUUIDService = async (
  uuid: string,
  companyId?: number
): Promise<Ticket> => {
  if (!uuid || !FORMATO_DE_UUID.test(String(uuid))) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const ticket = await Ticket.findOne({
    where: {
      uuid,
      // Escopo por empresa: sem ele, um uuid conhecido devolvia o atendimento
      // de QUALQUER cliente do CRM. Ele é aleatório e não se adivinha, mas a
      // régua deste projeto é a mesma em todo lugar — a empresa vem do token,
      // nunca do que o chamador mandou.
      ...(companyId ? { companyId } : {})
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
        attributes: ["name", "channel", "createdAt"]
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
    // `companyId` é o que faz a consulta usar o índice (companyId, ticketId).
    where: { companyId: ticket.companyId, ticketId: ticket.id, fromMe: false },
    order: [["createdAt", "DESC"]],
    attributes: ["createdAt"]
  });
  (ticket as any).setDataValue(
    "lastInboundAt",
    entradaQueAbreJanela(
      lastInbound ? lastInbound.createdAt : null,
      (ticket as any).whatsapp?.createdAt
    )
  );

  return ticket;
};

export default ShowTicketUUIDService;
