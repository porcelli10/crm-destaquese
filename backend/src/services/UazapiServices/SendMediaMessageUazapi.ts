import * as Sentry from "@sentry/node";
import path from "path";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { sendMedia } from "./uazapiApi";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { marcarEnvioUazapi, desmarcarEnvioUazapi } from "../../helpers/envioUazapiEmCurso";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
}

/** Converte o mimetype no mediaType local usado na persistência. */
const resolveLocalType = (mimetype: string): string => {
  const primary = mimetype.split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "application";
};

/** Converte o mimetype no `type` esperado pelo uazapi (/send/media). */
const resolveUazapiType = (mimetype: string): string => {
  const primary = mimetype.split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "document";
};

/**
 * Envia uma mídia pelo canal uazapi. O uazapi baixa o arquivo a partir de uma
 * URL pública, então usamos a URL do arquivo já salvo pelo multer na pasta
 * public (${BACKEND_URL}/public/<arquivo>).
 */
const SendMediaMessageUazapi = async ({
  media,
  ticket,
  body,
  autor
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp || !whatsapp.uazapiToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const bodyMessage = body ? formatBody(body, ticket.contact) : "";
  const localType = resolveLocalType(media.mimetype);
  const uazapiType = resolveUazapiType(media.mimetype);
  const fileName = path.basename(media.path);
  const publicUrl = `${process.env.BACKEND_URL}/public/${fileName}`;

  // Marca ANTES de chamar o uazapi: o eco pode chegar antes da gravação
  // abaixo (ver helpers/envioUazapiEmCurso).
  await marcarEnvioUazapi(whatsapp.id, ticket.contact.number);
  try {
    const response = await sendMedia(
      whatsapp.uazapiToken,
      ticket.contact.number,
      uazapiType,
      publicUrl,
      bodyMessage,
      uazapiType === "document" ? media.originalname : ""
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
        body: bodyMessage || media.originalname,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: localType,
        mediaUrl: fileName,
        // Envio retornou sucesso → mensagem ENVIADA: nasce em ack 2 (✓).
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: bodyMessage || media.originalname });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendMediaMessageUazapi", ticket, err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  } finally {
    await desmarcarEnvioUazapi(whatsapp.id, ticket.contact.number);
  }
};

export default SendMediaMessageUazapi;
