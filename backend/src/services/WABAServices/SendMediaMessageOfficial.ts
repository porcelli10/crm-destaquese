import * as Sentry from "@sentry/node";
import fs from "fs";
import path from "path";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import {
  codigoDoErroDaMeta,
  motivoDaFalhaNoEnvio
} from "../../helpers/motivoDaFalhaNoEnvio";
import {
  converterParaNotaDeVoz,
  corpoDaMidia,
  ehGravacaoDoPainel
} from "../../helpers/notaDeVoz";
import { ehNotaDeVozPronta } from "../../helpers/midiaDaBiblioteca";
import { sendOfficialMedia, uploadOfficialMedia } from "./whatsappOfficialApi";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
  /**
   * Manda este áudio como NOTA DE VOZ, dito com todas as letras.
   *
   * Sem ele, quem decide é a convenção do nome do arquivo
   * (`audio-record-site`), que serve para o gravador do painel e não para
   * quem manda um áudio guardado — a biblioteca de mídia do funil é o caso.
   *
   * **Não force esta bandeira num arquivo que precisa sobreviver ao envio sem
   * já ser Ogg/Opus**: o caminho de conversão APAGA o original, e foi para
   * isso que ele foi escrito (o `.mp3` do gravador não serve para mais nada
   * depois). Um arquivo já Ogg/Opus não passa por lá — ver abaixo.
   */
  comoNotaDeVoz?: boolean;
}

/**
 * Converte o mimetype do arquivo no tipo de mídia esperado pela Cloud API.
 */
const resolveOfficialType = (mimetype: string): string => {
  const primary = mimetype.split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "document";
};

const SendMediaMessageOfficial = async ({
  media,
  ticket,
  body,
  autor,
  comoNotaDeVoz
}: Request): Promise<void> => {
  // Busca a conexão completa (o ticket.whatsapp do ShowTicketService não traz
  // o token por segurança).
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const bodyMessage = body ? formatBody(body, ticket.contact) : "";
  const type = resolveOfficialType(media.mimetype);

  // O que o atendente FALOU no painel vira nota de voz; o que ele ANEXOU
  // continua arquivo de áudio. Ver helpers/notaDeVoz.
  let caminho = media.path;
  let mimetype = media.mimetype;
  let ehNotaDeVoz = false;

  const querNotaDeVoz =
    comoNotaDeVoz === undefined
      ? ehGravacaoDoPainel(media.originalname)
      : comoNotaDeVoz;

  /*
   * Áudio JÁ em Ogg/Opus não passa pela conversão — e a diferença não é
   * economia de ffmpeg: o ramo de baixo **apaga o arquivo de origem**, o que
   * destruiria um item da biblioteca de mídia no primeiro envio. Por isso o
   * áudio da biblioteca é convertido UMA vez, no cadastro.
   *
   * De quebra conserta um desperdício antigo: o Firefox grava Ogg/Opus, e a
   * nota de voz gravada nele estava sendo re-codificada à toa.
   */
  if (type === "audio" && querNotaDeVoz && ehNotaDeVozPronta(media.mimetype)) {
    ehNotaDeVoz = true;
  } else if (type === "audio" && querNotaDeVoz) {
    const convertido = await converterParaNotaDeVoz(media.path);

    if (convertido) {
      // O original não serve mais para nada: é o .ogg que vai à Meta e é ele
      // que o painel toca no histórico. Deixar os dois só duplicaria o disco.
      try {
        fs.unlinkSync(media.path);
      } catch {
        // best-effort: sobrar o arquivo antigo não quebra o envio
      }

      caminho = convertido;
      mimetype = "audio/ogg";
      ehNotaDeVoz = true;
    }
  }

  try {
    const fileBuffer = fs.readFileSync(caminho);

    const mediaId = await uploadOfficialMedia({
      whatsapp,
      fileBuffer,
      mimetype,
      filename: path.basename(caminho)
    });

    const wamid = await sendOfficialMedia({
      whatsapp,
      to: ticket.contact.number,
      type,
      mediaId,
      caption: bodyMessage,
      filename: media.originalname,
      voice: ehNotaDeVoz
    });

    await CreateMessageService({
      messageData: {
        id: wamid,
        ticketId: ticket.id,
        body: corpoDaMidia(bodyMessage, media.originalname, ehNotaDeVoz),
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: type,
        // o arquivo já foi salvo pelo multer na pasta public
        mediaUrl: path.basename(caminho),
        ack: 1
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: corpoDaMidia(bodyMessage, media.originalname) });

    // Encaminha a mídia enviada para a integração n8n/webhook (best-effort)
    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: wamid,
        body: corpoDaMidia(bodyMessage, media.originalname, ehNotaDeVoz),
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType: type,
        mediaUrl: path.basename(caminho)
      }
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendMediaMessageOfficial", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err), 400, codigoDoErroDaMeta(err));
  }
};

export default SendMediaMessageOfficial;
