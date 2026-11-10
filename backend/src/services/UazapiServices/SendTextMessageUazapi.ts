import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { sendText } from "./uazapiApi";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { marcarEnvioUazapi, desmarcarEnvioUazapi } from "../../helpers/envioUazapiEmCurso";

interface Request {
  body: string;
  ticket: Ticket;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
}

/**
 * Envia uma mensagem de texto pelo canal uazapi e persiste o registro
 * localmente (a API não devolve echo das mensagens enviadas por nós).
 */
const SendTextMessageUazapi = async ({
  body,
  ticket,
  autor
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp || !whatsapp.uazapiToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const formattedBody = formatBody(body, ticket.contact);

  // Marca ANTES de chamar o uazapi: o eco pode chegar antes da gravação
  // abaixo (ver helpers/envioUazapiEmCurso).
  await marcarEnvioUazapi(whatsapp.id, ticket.contact.number);
  try {
    const response = await sendText(
      whatsapp.uazapiToken,
      ticket.contact.number,
      formattedBody
    );

    const messageId =
      response?.messageid ||
      response?.id ||
      response?.message?.id ||
      `${new Date().getTime()}_uazapi`;

    await CreateMessageService({
      messageData: {
        id: messageId,
        ticketId: ticket.id,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: "conversation",
        // /send/text retornou sucesso (com messageid) → mensagem ENVIADA:
        // nasce em ack 2 (✓), não em 1 (reloginho de "aguardando envio").
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: formattedBody });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTextMessageUazapi", ticket, err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  } finally {
    await desmarcarEnvioUazapi(whatsapp.id, ticket.contact.number);
  }
};

export default SendTextMessageUazapi;
