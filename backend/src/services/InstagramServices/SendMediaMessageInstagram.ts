import * as Sentry from "@sentry/node";
import path from "path";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import marcarInstagramDesconectadoSeTokenInvalido from "./MarcarInstagramDesconectadoService";
import { corpoDaMidia } from "../../helpers/notaDeVoz";
import {
  sendInstagramAttachment,
  sendInstagramText,
  resolveInstagramAttachmentType
} from "./instagramApi";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
}

/** Tipo guardado no CRM (o da Meta é outro vocabulário — ver instagramApi). */
const resolveLocalMediaType = (mimetype: string): string => {
  const primary = (mimetype || "").split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "application";
};

/**
 * Envia uma mídia pelo Instagram Direct.
 *
 * A Meta busca o arquivo numa URL pública — não há upload prévio como no
 * WhatsApp oficial (`/media` → media id). Usamos a URL do arquivo que o multer
 * já salvou na RAIZ de public/ (`${BACKEND_URL}/public/<arquivo>`); em
 * subpasta o envio até funciona, mas o download da mensagem dentro do CRM
 * quebra, porque o frontend monta o link a partir do basename.
 *
 * O Instagram não aceita legenda junto do anexo: `message` leva ou `text` ou
 * `attachment`, nunca os dois. Quando há legenda, ela vai como uma segunda
 * mensagem de texto — por isso duas chamadas e dois registros.
 */
const SendMediaMessageInstagram = async ({
  media,
  ticket,
  body,
  autor
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const bodyMessage = body ? formatBody(body, ticket.contact) : "";
  const mediaType = resolveLocalMediaType(media.mimetype);
  const fileName = path.basename(media.path);
  const publicUrl = `${process.env.BACKEND_URL}/public/${fileName}`;

  try {
    const messageId = await sendInstagramAttachment({
      whatsapp,
      to: ticket.contact.number,
      type: resolveInstagramAttachmentType(media.mimetype),
      url: publicUrl
    });

    await CreateMessageService({
      messageData: {
        id: messageId || `${new Date().getTime()}_ig`,
        ticketId: ticket.id,
        body: corpoDaMidia(undefined, media.originalname),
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

    await ticket.update({ lastMessage: corpoDaMidia(bodyMessage, media.originalname) });

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: messageId,
        body: corpoDaMidia(undefined, media.originalname),
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType,
        mediaUrl: fileName
      },
      channel: "instagram"
    });

    // Legenda como mensagem separada (ver comentário acima). Best-effort: o
    // anexo já saiu, e falhar aqui não deve devolver erro de "não enviou".
    if (bodyMessage) {
      try {
        const captionId = await sendInstagramText({
          whatsapp,
          to: ticket.contact.number,
          body: bodyMessage
        });

        await CreateMessageService({
          messageData: {
            id: captionId || `${new Date().getTime()}_ig_caption`,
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
          "SendMediaMessageInstagram (legenda)",
          ticket,
          captionErr
        );
      }
    }
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendMediaMessageInstagram", ticket, err);
    await marcarInstagramDesconectadoSeTokenInvalido(whatsapp, err);
    throw new AppError(motivoDaFalhaNoEnvio(err, "instagram"));
  }
};

export default SendMediaMessageInstagram;
