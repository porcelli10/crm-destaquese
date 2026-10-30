import * as Sentry from "@sentry/node";
import path from "path";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { corpoDaMidia } from "../../helpers/notaDeVoz";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import {
  resolveMessengerAttachmentType,
  sendMessengerAttachment,
  sendMessengerText
} from "./messengerApi";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  autor?: AutorDaMensagem;
}

const resolveLocalMediaType = (mimetype: string): string => {
  const primary = (mimetype || "").split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "application";
};

/**
 * Envia mídia pelo Messenger. A Meta busca o arquivo numa URL pública: usamos a
 * do arquivo que o multer salvou na RAIZ de public/ (em subpasta o envio
 * funciona, mas o download dentro do CRM quebra — o frontend monta o link pelo
 * basename).
 *
 * Anexo e legenda não vão na mesma mensagem: a legenda sai como uma segunda
 * mensagem de texto, por isso dois registros.
 */
const SendMediaMessageMessenger = async ({
  media,
  ticket,
  body,
  autor
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp || !whatsapp.messengerPageToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const bodyMessage = body ? formatBody(body, ticket.contact) : "";
  const mediaType = resolveLocalMediaType(media.mimetype);
  const fileName = path.basename(media.path);
  const publicUrl = `${process.env.BACKEND_URL}/public/${fileName}`;

  try {
    const messageId = await sendMessengerAttachment({
      whatsapp,
      to: ticket.contact.number,
      type: resolveMessengerAttachmentType(media.mimetype),
      url: publicUrl
    });

    const corpo = corpoDaMidia(undefined, media.originalname);

    await CreateMessageService({
      messageData: {
        id: messageId || `${new Date().getTime()}_fb`,
        ticketId: ticket.id,
        body: corpo,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType,
        mediaUrl: fileName,
        // 2 = enviada: a Meta aceitou e devolveu o id. Este canal não manda status
        // de entrega depois, e com 1 o relógio de "pendente" ficava para sempre.
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({
      lastMessage: corpoDaMidia(bodyMessage, media.originalname)
    });

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: messageId,
        body: corpo,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType,
        mediaUrl: fileName
      },
      channel: "messenger"
    });

    // Legenda separada. Best-effort: o anexo já saiu.
    if (bodyMessage) {
      try {
        const captionId = await sendMessengerText({
          whatsapp,
          to: ticket.contact.number,
          body: bodyMessage
        });
        await CreateMessageService({
          messageData: {
            id: captionId || `${new Date().getTime()}_fb_caption`,
            ticketId: ticket.id,
            body: bodyMessage,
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
      } catch (captionErr: any) {
        Sentry.captureException(captionErr);
        logDeFalhaNoEnvio(
          "SendMediaMessageMessenger (legenda)",
          ticket,
          captionErr
        );
      }
    }
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendMediaMessageMessenger", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err, "messenger"));
  }
};

export default SendMediaMessageMessenger;
