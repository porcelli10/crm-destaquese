import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { sendMessengerText } from "./messengerApi";

interface Request {
  body: string;
  ticket: Ticket;
  autor?: AutorDaMensagem;
}

/**
 * Envia texto pelo Messenger e grava a mensagem.
 *
 * Janela de 24h, sem template (como o Instagram): fora dela o envio tenta a tag
 * `HUMAN_AGENT` (7 dias) e, não havendo, sobe como AppError — o atendente
 * precisa ver que a mensagem não saiu.
 */
const SendTextMessageMessenger = async ({
  body,
  ticket,
  autor
}: Request): Promise<void> => {
  // ticket.whatsapp do ShowTicketService não traz o token por segurança.
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp || !whatsapp.messengerPageToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const formattedBody = formatBody(body, ticket.contact);

  try {
    const messageId = await sendMessengerText({
      whatsapp,
      to: ticket.contact.number,
      body: formattedBody
    });

    await CreateMessageService({
      messageData: {
        id: messageId || `${new Date().getTime()}_fb`,
        ticketId: ticket.id,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: "conversation",
        // 2 = enviada: a Meta aceitou e devolveu o id. Este canal não manda status
        // de entrega depois, e com 1 o relógio de "pendente" ficava para sempre.
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: formattedBody });

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: messageId,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType: "conversation"
      },
      channel: "messenger"
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTextMessageMessenger", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err, "messenger"));
  }
};

export default SendTextMessageMessenger;
