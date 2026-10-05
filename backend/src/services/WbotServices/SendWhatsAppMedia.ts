import { WAMessage, AnyMessageContent } from "baileys";
import * as Sentry from "@sentry/node";
import fs from "fs";
import { exec } from "child_process";
import path from "path";
import ffmpegPath from "@ffmpeg-installer/ffmpeg";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem } from "../../helpers/autorDaMensagem";
import { lookup } from "mime-types";
import formatBody from "../../helpers/Mustache";
import SendMediaMessageOfficial from "../WABAServices/SendMediaMessageOfficial";
import SendMediaMessageHub from "../HubServices/SendMediaMessageHub";
import SendMediaMessageIaSolution from "../IaSolutionServices/SendMediaMessageIaSolution";
import SendMediaMessageUazapi from "../UazapiServices/SendMediaMessageUazapi";
import SendMediaMessageInstagram from "../InstagramServices/SendMediaMessageInstagram";
import SendMediaMessageTelegram from "../TelegramServices/SendMediaMessageTelegram";
import SendMediaMessageMessenger from "../MessengerServices/SendMediaMessageMessenger";
import { ehGravacaoDoPainel } from "../../helpers/notaDeVoz";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
  /**
   * Manda o áudio como NOTA DE VOZ, dito com todas as letras em vez de
   * deduzido do nome do arquivo.
   *
   * Existe para quem envia áudio GUARDADO — a biblioteca de mídia do funil —,
   * onde a convenção `audio-record-site` do gravador do painel não vale. Hoje
   * só o canal oficial a respeita; nos outros o áudio segue como anexo, que é
   * o comportamento que eles já tinham.
   */
  comoNotaDeVoz?: boolean;
}

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

const processAudio = async (audio: string): Promise<string> => {
  const outputAudio = `${publicFolder}/${new Date().getTime()}.mp3`;
  return new Promise((resolve, reject) => {
    exec(
      `${ffmpegPath.path} -i ${audio} -vn -ab 128k -ar 44100 -f ipod ${outputAudio} -y`,
      (error, _stdout, _stderr) => {
        if (error) reject(error);
        fs.unlinkSync(audio);
        resolve(outputAudio);
      }
    );
  });
};

const processAudioFile = async (audio: string): Promise<string> => {
  const outputAudio = `${publicFolder}/${new Date().getTime()}.mp3`;
  return new Promise((resolve, reject) => {
    exec(
      `${ffmpegPath.path} -i ${audio} -vn -ar 44100 -ac 2 -b:a 192k ${outputAudio}`,
      (error, _stdout, _stderr) => {
        if (error) reject(error);
        fs.unlinkSync(audio);
        resolve(outputAudio);
      }
    );
  });
};

export const getMessageOptions = async (
  fileName: string,
  pathMedia: string,
  body?: string
): Promise<any> => {
  const mimeType = lookup(pathMedia) || "";
  const typeMessage = mimeType.split("/")[0];

  try {
    if (!mimeType) {
      throw new Error("Invalid mimetype");
    }
    let options: AnyMessageContent;

    if (typeMessage === "video") {
      options = {
        video: fs.readFileSync(pathMedia),
        caption: body ? body : "",
        fileName: fileName
        // gifPlayback: true
      };
    } else if (typeMessage === "audio") {
      const typeAudio = true; //fileName.includes("audio-record-site");
      const convert = await processAudio(pathMedia);
      if (typeAudio) {
        options = {
          audio: fs.readFileSync(convert),
          mimetype: typeAudio ? "audio/mp4" : mimeType,
          caption: body ? body : null,
          ptt: true
        };
      } else {
        options = {
          audio: fs.readFileSync(convert),
          mimetype: typeAudio ? "audio/mp4" : mimeType,
          caption: body ? body : null,
          ptt: true
        };
      }
    } else if (typeMessage === "document") {
      options = {
        document: fs.readFileSync(pathMedia),
        caption: body ? body : null,
        fileName: fileName,
        mimetype: mimeType
      };
    } else if (typeMessage === "application") {
      options = {
        document: fs.readFileSync(pathMedia),
        caption: body ? body : null,
        fileName: fileName,
        mimetype: mimeType
      };
    } else {
      options = {
        image: fs.readFileSync(pathMedia),
        caption: body ? body : null
      };
    }

    return options;
  } catch (e) {
    Sentry.captureException(e);
    console.log(e);
    return null;
  }
};

const SendWhatsAppMedia = async ({
  media,
  ticket,
  body,
  autor,
  comoNotaDeVoz
}: Request): Promise<WAMessage> => {
  // Canal oficial (Meta Cloud API): envia via Graph API e persiste localmente
  if (ticket.whatsapp?.channel === "official") {
    await SendMediaMessageOfficial({
      media,
      ticket,
      body,
      autor,
      comoNotaDeVoz
    });
    return {} as WAMessage;
  }

  // Canal Hub NotificaMe (WhatsApp/Facebook/Instagram): envia via SDK do Hub
  if (ticket.whatsapp?.channel === "hub") {
    await SendMediaMessageHub({ media, ticket, body, autor });
    return {} as WAMessage;
  }

  // Canal Instagram Direct nativo (Graph API da Meta)
  if (ticket.whatsapp?.channel === "instagram") {
    await SendMediaMessageInstagram({ media, ticket, body, autor });
    return {} as WAMessage;
  }

  // Canal Messenger nativo (Página do Facebook)
  if (ticket.whatsapp?.channel === "messenger") {
    await SendMediaMessageMessenger({ media, ticket, body, autor });
    return {} as WAMessage;
  }

  // Canal Telegram (Bot API; também atende contas Premium pelo Telegram Business)
  if (ticket.whatsapp?.channel === "telegram") {
    await SendMediaMessageTelegram({ media, ticket, body, autor, comoNotaDeVoz });
    return {} as WAMessage;
  }

  // Canal iaSolution Hub (WhatsApp Cloud API): envia via API REST do iaSolution
  if (ticket.whatsapp?.channel === "iasolution") {
    await SendMediaMessageIaSolution({ media, ticket, body, autor });
    return {} as WAMessage;
  }

  // Canal uazapi (uazapiGO): envia via API REST do uazapi
  if (ticket.whatsapp?.channel === "uazapi") {
    await SendMediaMessageUazapi({ media, ticket, body, autor });
    return {} as WAMessage;
  }

  try {
    const wbot = await GetTicketWbot(ticket);

    const pathMedia = media.path;
    const typeMessage = media.mimetype.split("/")[0];
    let options: AnyMessageContent;
    const bodyMessage = formatBody(body, ticket.contact);

    if (typeMessage === "video") {
      options = {
        video: fs.readFileSync(pathMedia),
        caption: bodyMessage,
        fileName: media.originalname
        // gifPlayback: true
      };
    } else if (typeMessage === "audio") {
      const typeAudio = ehGravacaoDoPainel(media.originalname);
      if (typeAudio) {
        const convert = await processAudio(media.path);
        options = {
          audio: fs.readFileSync(convert),
          mimetype: typeAudio ? "audio/mp4" : media.mimetype,
          ptt: true
        };
      } else {
        const convert = await processAudioFile(media.path);
        options = {
          audio: fs.readFileSync(convert),
          mimetype: typeAudio ? "audio/mp4" : media.mimetype
        };
      }
    } else if (typeMessage === "document" || typeMessage === "text") {
      options = {
        document: fs.readFileSync(pathMedia),
        caption: bodyMessage,
        fileName: media.originalname,
        mimetype: media.mimetype
      };
    } else if (typeMessage === "application") {
      options = {
        document: fs.readFileSync(pathMedia),
        caption: bodyMessage,
        fileName: media.originalname,
        mimetype: media.mimetype
      };
    } else {
      options = {
        image: fs.readFileSync(pathMedia),
        caption: bodyMessage
      };
    }

    const sentMessage = await wbot.sendMessage(
      `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
      {
        ...options
      }
    );

    await ticket.update({ lastMessage: bodyMessage });

    return sentMessage;
  } catch (err) {
    Sentry.captureException(err);
    console.log(err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }
};

export default SendWhatsAppMedia;
