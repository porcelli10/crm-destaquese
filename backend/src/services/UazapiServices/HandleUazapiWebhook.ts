import fs from "fs";
import path from "path";
import axios from "axios";
import { extension as mimeExtension } from "mime-types";
import * as Sentry from "@sentry/node";

import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { stopUazapiPoller } from "./StartUazapiSession";
import DispatchUazapiIntegration from "./DispatchUazapiIntegration";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

// O uazapi entrega o evento em formatos ligeiramente diferentes conforme a
// versão. Normalizamos aqui os campos que usamos.
const getEventType = (payload: any): string =>
  String(payload?.EventType || payload?.event || payload?.type || "").toLowerCase();

const getMessage = (payload: any): any =>
  payload?.message || payload?.data?.message || payload?.data || null;

/** Extrai só os dígitos do número a partir de um jid (5511...@s.whatsapp.net). */
const numberFromJid = (jid?: string): string => {
  if (!jid) return "";
  return String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");
};

/** Mapeia o messageType do uazapi para o mediaType local + tipo do uazapi. */
const resolveMedia = (messageType: string): string | null => {
  const t = (messageType || "").toLowerCase();
  if (t.includes("image")) return "image";
  if (t.includes("video")) return "video";
  if (t.includes("audio") || t.includes("ptt")) return "audio";
  if (t.includes("sticker")) return "image";
  if (t.includes("document")) return "application";
  return null;
};

const downloadAndStoreMedia = async (
  fileUrl: string
): Promise<{ fileName: string; mimeType: string } | null> => {
  try {
    const { data, headers } = await axios.get(fileUrl, {
      responseType: "arraybuffer",
      timeout: 60000
    });
    const buffer = Buffer.from(data);
    const mimeType = String(headers?.["content-type"] || "").split(";")[0];
    const ext = mimeType ? mimeExtension(mimeType) || "bin" : "bin";
    const fileName = `${new Date().getTime()}_uazapi.${ext}`;

    if (!fs.existsSync(publicFolder)) {
      fs.mkdirSync(publicFolder, { recursive: true });
    }
    fs.writeFileSync(path.join(publicFolder, fileName), buffer);
    return { fileName, mimeType };
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao baixar mídia do uazapi (${fileUrl}): ${err}`);
    return null;
  }
};

const mapAck = (status: string): number => {
  switch ((status || "").toUpperCase()) {
    case "SENT":
    case "SERVER_ACK":
      return 1;
    case "DELIVERED":
    case "DELIVERY_ACK":
      return 2;
    case "READ":
      return 3;
    case "PLAYED":
      return 4;
    case "ERROR":
    case "FAILED":
      return 5;
    default:
      return 0;
  }
};

/** Atualiza o status da conexão quando o uazapi avisa (evento connection). */
const handleConnection = async (
  whatsapp: Whatsapp,
  payload: any
): Promise<void> => {
  const instance = payload?.instance || payload?.data?.instance || payload?.data || {};
  const st = String(instance?.status || payload?.status || "").toLowerCase();
  const connected =
    st === "connected" ||
    instance?.loggedIn === true ||
    payload?.connected === true;

  if (connected) {
    stopUazapiPoller(whatsapp.id);
    await whatsapp.update({
      status: "CONNECTED",
      qrcode: "",
      session: instance?.owner || whatsapp.session || ""
    });
  } else if (st === "disconnected") {
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
  } else {
    return;
  }

  getIO()
    .to(`company-${whatsapp.companyId}-mainchannel`)
    .emit(`company-${whatsapp.companyId}-whatsappSession`, {
      action: "update",
      session: whatsapp
    });
};

const handleIncomingMessage = async (
  whatsapp: Whatsapp,
  raw: any
): Promise<void> => {
  const messages = Array.isArray(raw) ? raw : [raw];

  for (const message of messages) {
    if (!message) continue;

    // Ignora mensagens de grupo: o remetente vem como @lid e não temos o
    // telefone real do participante.
    if (message?.isGroup === true) continue;

    // O número real do contato está no chatid (@s.whatsapp.net). O campo
    // `sender` é um @lid interno do WhatsApp, NÃO o telefone.
    const chatid = String(message?.chatid || "");
    if (!chatid.includes("@s.whatsapp.net")) continue;
    const number = numberFromJid(chatid);
    if (!number) continue;

    const companyId = whatsapp.companyId;
    const fromMe = message?.fromMe === true;
    const messageId =
      message?.messageid || message?.id || `${new Date().getTime()}_uazapi`;

    let body = message?.text || "";
    let mediaType = "conversation";
    let mediaFileName: string | undefined;

    // Só baixa a mídia para public/ quando ela vai ser usada:
    //  - recebidas: sempre (o CRM exibe o arquivo);
    //  - enviadas (fromMe): apenas se a conexão tem integração (agente) — senão
    //    o download seria desperdiçado, pois não há dispatch nem registro no CRM.
    const media = resolveMedia(message?.messageType);
    const wantMedia = !fromMe || Boolean(whatsapp.integrationId);

    if (media && message?.fileURL && wantMedia) {
      const stored = await downloadAndStoreMedia(message.fileURL);
      if (stored) {
        mediaFileName = stored.fileName;
        mediaType = media;
      }
    }

    let ticket: Ticket | undefined;
    let contactName = number;
    let contactNumber = number;

    if (!fromMe) {
      // Mensagem RECEBIDA: cria contato/ticket e persiste no CRM.
      contactName = message?.senderName || number;

      const contact = await CreateOrUpdateContactService({
        name: contactName,
        number,
        isGroup: false,
        companyId,
        whatsappId: whatsapp.id
      });

      ticket = await FindOrCreateTicketService(
        contact,
        whatsapp.id,
        1,
        companyId
      );

      await CreateMessageService({
        messageData: {
          id: messageId,
          ticketId: ticket.id,
          contactId: contact.id,
          body,
          fromMe: false,
          read: false,
          mediaType,
          mediaUrl: mediaFileName
        },
        companyId
      });

      await ticket.update({
        lastMessage: body || (mediaFileName ? "📎 mídia" : "")
      });

      contactName = contact.name;
      contactNumber = contact.number;
    }
    // Mensagem ENVIADA (fromMe): NÃO cria registro no CRM — o envio pelo próprio
    // sistema já persistiu a mensagem, e o eco do celular não deve virar ticket.
    // Apenas encaminha ao agente abaixo.

    // Encaminha ao agente externo — RECEBIDAS e ENVIADAS (fromMe). O filtro/
    // tratamento por fromMe é responsabilidade do agente.
    await DispatchUazapiIntegration({
      whatsapp,
      ticket,
      contact: { name: contactName, number: contactNumber },
      message: {
        id: messageId,
        body,
        fromMe,
        mediaType,
        fileName: mediaFileName
      },
      raw: message
    });
  }
};

const handleMessageUpdate = async (payload: any): Promise<void> => {
  const upd = payload?.message || payload?.data || payload;
  const messageId = upd?.messageid || upd?.id;
  if (!messageId) return;

  const message = await Message.findByPk(messageId);
  if (!message) return;

  const ack = mapAck(upd?.status);
  if (ack > message.ack) {
    await message.update({ ack });
    if (message.companyId) {
      getIO()
        .to(message.ticketId.toString())
        .emit(`company-${message.companyId}-appMessage`, {
          action: "update",
          message
        });
    }
  }
};

/**
 * Processa um evento do webhook do uazapi para a conexão `whatsappId`.
 * Eventos tratados: connection, messages, messages_update.
 */
const HandleUazapiWebhook = async (
  whatsappId: string | number,
  payload: any
): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp || whatsapp.channel !== "uazapi") {
    logger.warn(`Webhook uazapi para conexão inexistente/errada: ${whatsappId}`);
    return;
  }

  const eventType = getEventType(payload);

  try {
    if (eventType === "connection") {
      await handleConnection(whatsapp, payload);
      return;
    }

    if (eventType === "messages_update" || eventType === "messages_status") {
      await handleMessageUpdate(payload);
      return;
    }

    if (eventType === "messages" || eventType === "message") {
      await handleIncomingMessage(whatsapp, getMessage(payload));
      return;
    }
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao processar webhook uazapi (${eventType}): ${err}`);
  }
};

export default HandleUazapiWebhook;
