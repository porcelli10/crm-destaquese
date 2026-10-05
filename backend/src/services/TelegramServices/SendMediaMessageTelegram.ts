import * as Sentry from "@sentry/node";
import fs from "fs";
import path from "path";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { motivoDoTelegram } from "../../helpers/motivoDoTelegram";
import { idDaMensagem } from "../../helpers/mensagemDoTelegram";
import {
  converterParaNotaDeVoz,
  corpoDaMidia,
  ehGravacaoDoPainel
} from "../../helpers/notaDeVoz";
import { ehNotaDeVozPronta } from "../../helpers/midiaDaBiblioteca";
import { metodoDeEnvioDoTelegram } from "../../helpers/metodoDeEnvioDoTelegram";
import { tgCall, tgUpload } from "./telegramApi";

interface Request {
  media: Express.Multer.File;
  ticket: Ticket;
  body?: string;
  autor?: AutorDaMensagem;
  /** Dito por quem já sabe que é nota de voz (biblioteca de mídia do funil). */
  comoNotaDeVoz?: boolean;
}

/** Limite da legenda no Telegram; acima disso ela vai como mensagem à parte. */
const LIMITE_DA_LEGENDA = 1024;

const resolveLocalMediaType = (mimetype: string): string => {
  const primary = (mimetype || "").split("/")[0];
  if (primary === "image" || primary === "video" || primary === "audio") {
    return primary;
  }
  return "application";
};

const SendMediaMessageTelegram = async ({
  media,
  ticket,
  body,
  autor,
  comoNotaDeVoz
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp || !whatsapp.telegramBotToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const contato = await Contact.findByPk(ticket.contactId, {
    attributes: ["id", "name", "number", "telegramBusinessConnectionId"]
  });
  if (!contato) throw new AppError("ERR_SENDING_WAPP_MSG");

  const bodyMessage = body ? formatBody(body, ticket.contact) : "";

  let caminho = media.path;
  let mimetype = media.mimetype;
  let nomeEnviado = media.originalname;
  let ehVoz = false;

  /*
   * Gravação do painel vira NOTA DE VOZ: o Telegram só toca como voz em
   * Ogg/Opus, e o gravador do navegador produz MP3. É o mesmo conversor do
   * canal oficial. Falhando, o áudio sai como arquivo — melhor que não sair.
   */
  const querVoz =
    comoNotaDeVoz === undefined
      ? ehGravacaoDoPainel(media.originalname)
      : comoNotaDeVoz;

  if (resolveLocalMediaType(mimetype) === "audio" && querVoz) {
    if (ehNotaDeVozPronta(mimetype)) {
      ehVoz = true;
    } else {
      const convertido = await converterParaNotaDeVoz(media.path);
      if (convertido) {
        try {
          fs.unlinkSync(media.path);
        } catch {
          // sobrar o original não quebra o envio
        }
        caminho = convertido;
        mimetype = "audio/ogg";
        nomeEnviado = path.basename(convertido);
        ehVoz = true;
      }
    }
  }

  const fileName = path.basename(caminho);
  const mediaType = resolveLocalMediaType(mimetype);
  const legendaNoAnexo =
    bodyMessage.length > 0 && bodyMessage.length <= LIMITE_DA_LEGENDA && !ehVoz;
  const { metodo, campo } = metodoDeEnvioDoTelegram(mimetype, ehVoz);

  try {
    const resultado = await tgUpload<{ message_id: number }>(
      whatsapp.telegramBotToken,
      metodo,
      {
        chat_id: contato.number,
        caption: legendaNoAnexo ? bodyMessage : undefined,
        business_connection_id:
          contato.telegramBusinessConnectionId || undefined
      },
      { campo, caminho, nome: nomeEnviado, mimetype }
    );

    const id = idDaMensagem(
      whatsapp.telegramBotId,
      contato.number,
      resultado.message_id
    );
    const corpo = corpoDaMidia(
      legendaNoAnexo ? bodyMessage : undefined,
      media.originalname,
      ehVoz
    );

    await CreateMessageService({
      messageData: {
        id,
        ticketId: ticket.id,
        body: corpo,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType,
        mediaUrl: fileName,
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: corpo });

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id,
        body: corpo,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType,
        mediaUrl: fileName
      },
      channel: "telegram"
    });

    // Legenda que não coube no anexo (ou de nota de voz, que não tem legenda)
    // vai como mensagem separada. Best-effort: o anexo já saiu.
    if (bodyMessage && !legendaNoAnexo) {
      try {
        const texto = await tgCall<{ message_id: number }>(
          whatsapp.telegramBotToken,
          "sendMessage",
          {
            chat_id: contato.number,
            text: bodyMessage,
            ...(contato.telegramBusinessConnectionId
              ? {
                  business_connection_id: contato.telegramBusinessConnectionId
                }
              : {})
          }
        );
        await CreateMessageService({
          messageData: {
            id: idDaMensagem(
              whatsapp.telegramBotId,
              contato.number,
              texto.message_id
            ),
            ticketId: ticket.id,
            body: bodyMessage,
            fromMe: true,
            ...camposDoAutor(autor),
            read: true,
            mediaType: "conversation",
            ack: 2
          },
          companyId: ticket.companyId
        });
      } catch (captionErr: any) {
        Sentry.captureException(captionErr);
        logDeFalhaNoEnvio(
          "SendMediaMessageTelegram (legenda)",
          ticket,
          captionErr
        );
      }
    }
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendMediaMessageTelegram", ticket, err);
    throw new AppError(motivoDoTelegram(err));
  }
};

export default SendMediaMessageTelegram;
