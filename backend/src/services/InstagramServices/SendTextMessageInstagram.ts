import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { sendInstagramText } from "./instagramApi";
import marcarInstagramDesconectadoSeTokenInvalido from "./MarcarInstagramDesconectadoService";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";

interface Request {
  body: string;
  ticket: Ticket;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
}

/**
 * Envia uma mensagem de texto pelo Instagram Direct e persiste o registro
 * localmente. O echo (`is_echo`) chega pelo webhook depois, mas é descartado
 * lá — quem grava a mensagem enviada é aqui.
 *
 * JANELA DE 24H, SEM SAÍDA: diferente do WhatsApp, o Instagram não tem
 * template. Passadas 24h desde a última mensagem do cliente, a Meta recusa o
 * envio (erro #10) e não existe forma de reabrir a conversa — nem pagando.
 * Por isso o erro sobe como AppError em vez de ser engolido: o atendente
 * precisa ver que a mensagem não saiu, senão fica esperando resposta de uma
 * mensagem que nunca chegou.
 */
const SendTextMessageInstagram = async ({
  body,
  ticket,
  autor
}: Request): Promise<void> => {
  // ticket.whatsapp do ShowTicketService não traz o token por segurança.
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const formattedBody = formatBody(body, ticket.contact);

  try {
    const messageId = await sendInstagramText({
      whatsapp,
      to: ticket.contact.number,
      body: formattedBody
    });

    await CreateMessageService({
      messageData: {
        id: messageId || `${new Date().getTime()}_ig`,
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
      channel: "instagram"
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTextMessageInstagram", ticket, err);
    await marcarInstagramDesconectadoSeTokenInvalido(whatsapp, err);
    throw new AppError(motivoDaFalhaNoEnvio(err, "instagram"));
  }
};

export default SendTextMessageInstagram;
