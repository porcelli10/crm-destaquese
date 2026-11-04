import fs from "fs";
import path from "path";
import axios from "axios";
import { extension as mimeExtension } from "mime-types";
import * as Sentry from "@sentry/node";

import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService, {
  SOMAR_UMA_NAO_LIDA
} from "../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import DetectarOrigemDoLeadService from "../LeadOriginServices/DetectarOrigemDoLeadService";
import RunMessageReceivedAutomationsService from "../KanbanAutomationServices/RunMessageReceivedAutomationsService";
import MarcarLeadOrganicoService from "../LeadOriginServices/MarcarLeadOrganicoService";
import DistribuirAtendimentoService from "../TicketDistributionServices/DistribuirAtendimentoService";
import AcceptTicketFromPhoneReply from "../TicketServices/AcceptTicketFromPhoneReply";
import isSafePublicUrl from "../../helpers/isSafePublicUrl";
import emFilaPorChave from "../../helpers/filaPorChave";
import { comRetentativaDeRede } from "../../helpers/retentativaDeRede";
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";
import { lerMensagemDoMessenger } from "../../helpers/mensagemDoMessenger";
import { fetchMessengerProfile } from "./messengerApi";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

/**
 * Baixa o anexo. A URL vem pronta no payload (CDN da Meta, assinada) e, por vir
 * de fora, passa pelo `isSafePublicUrl` antes — a checagem de SSRF fica FORA da
 * retentativa: URL recusada é decisão nossa, não falha transitória.
 */
const baixarAnexo = async (
  url: string
): Promise<{ fileName: string } | null> => {
  if (!(await isSafePublicUrl(url))) {
    logger.warn(`Messenger: URL de mídia bloqueada (SSRF): ${url}`);
    return null;
  }
  return comRetentativaDeRede(
    async () => {
      const resposta = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 60000
      });
      const contentType = String(resposta.headers["content-type"] || "");
      const mime = contentType.split(";")[0] || "application/octet-stream";
      const ext = mimeExtension(mime) || "bin";
      const fileName = `${Date.now()}_fb.${ext}`;
      if (!fs.existsSync(publicFolder)) {
        fs.mkdirSync(publicFolder, { recursive: true });
      }
      fs.writeFileSync(
        path.join(publicFolder, fileName),
        Buffer.from(resposta.data)
      );
      return { fileName };
    },
    { descricao: `Download da mídia do Messenger (${url})` }
  );
};

const findMessengerConnection = async (pageId: string): Promise<Whatsapp | null> =>
  Whatsapp.findOne({ where: { channel: "messenger", messengerPageId: pageId } });

/**
 * Eco de uma mensagem que a PÁGINA enviou. O que o CRM mandou já está no banco
 * com o mesmo `mid` (os senders gravam assim que a Meta responde); o que não
 * está foi digitado pelo celular ou pelo Meta Business Suite — o equivalente do
 * `smb_message_echoes` da Coexistência: entra como "pelo celular", leva o
 * atendimento para Equipe e o agente de IA se pausa.
 *
 * Nunca lança: erro ao gravar um eco não pode derrubar a entrada.
 */
const gravarEco = async (
  whatsapp: Whatsapp,
  event: any,
  msg: any
): Promise<void> => {
  try {
    if (msg.mid && (await Message.findByPk(msg.mid))) return;

    // No eco, o cliente é o `recipient`.
    const psid = event?.recipient?.id;
    if (!psid) return;

    const { body, media } = lerMensagemDoMessenger(msg);
    let mediaUrl: string | undefined;
    let mediaType = "conversation";
    if (media?.url) {
      const salvo = await baixarAnexo(media.url);
      if (salvo) {
        mediaUrl = salvo.fileName;
        mediaType = media.mediaType;
      }
    }
    if (!body && !mediaUrl) return;

    const perfil = await fetchMessengerProfile(whatsapp, psid);
    const contact = await CreateOrUpdateContactService({
      name: perfil.name || psid,
      number: psid,
      isGroup: false,
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id,
      profilePicUrl: perfil.profilePic || undefined
    });

    const ticket = await FindOrCreateTicketService(
      contact,
      whatsapp.id,
      0,
      whatsapp.companyId
    );

    await CreateMessageService({
      messageData: {
        id: msg.mid || `${Date.now()}_fb`,
        ticketId: ticket.id,
        contactId: contact.id,
        body,
        fromMe: true,
        read: true,
        // O eco só existe porque a mensagem JÁ SAIU.
        ack: 2,
        mediaType,
        mediaUrl,
        ...camposDoAutor(AUTOR_CELULAR)
      },
      companyId: whatsapp.companyId
    });
    await ticket.update({ lastMessage: body });

    await AcceptTicketFromPhoneReply(ticket, whatsapp.companyId, "Messenger");

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      contact,
      message: { id: msg.mid, body, fromMe: true, mediaType, mediaUrl },
      raw: msg,
      source: "smb_app",
      channel: "messenger"
    });
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao processar eco do Messenger: ${err}`);
  }
};

const processarEvento = async (
  whatsapp: Whatsapp,
  event: any
): Promise<void> => {
  const msg = event?.message;

  // Entrega, leitura, postback, referral: não assinamos nem tratamos.
  if (!msg) {
    const tipo = Object.keys(event || {}).find(
      k => !["sender", "recipient", "timestamp"].includes(k)
    );
    logger.info(`Messenger: evento "${tipo || "desconhecido"}" não tratado`);
    return;
  }

  if (msg.is_echo) {
    await gravarEco(whatsapp, event, msg);
    return;
  }

  // A Meta reentrega o que não recebe 200 a tempo.
  if (msg.mid && (await Message.findByPk(msg.mid))) return;

  const psid = event?.sender?.id;
  if (!psid) return;

  const { body, media } = lerMensagemDoMessenger(msg);

  let mediaUrl: string | undefined;
  let mediaType = "conversation";
  if (media?.url) {
    const salvo = await baixarAnexo(media.url);
    if (salvo) {
      mediaUrl = salvo.fileName;
      mediaType = media.mediaType;
    }
  }

  // Sem nada aproveitável viraria balão em branco e body vazio para o agente.
  if (!body && !mediaUrl) {
    logger.warn(
      `Messenger: mensagem ${msg.mid} sem conteúdo aproveitável — ignorada. Payload: ${JSON.stringify(
        msg
      )}`
    );
    return;
  }

  const { companyId } = whatsapp;
  const perfil = await fetchMessengerProfile(whatsapp, psid);

  const contact = await CreateOrUpdateContactService({
    name: perfil.name || psid,
    number: psid,
    isGroup: false,
    companyId,
    whatsappId: whatsapp.id,
    profilePicUrl: perfil.profilePic || undefined
  });

  const ticket = await FindOrCreateTicketService(
    contact,
    whatsapp.id,
    SOMAR_UMA_NAO_LIDA,
    companyId
  );

  await CreateMessageService({
    messageData: {
      id: msg.mid || `${Date.now()}_fb`,
      ticketId: ticket.id,
      contactId: contact.id,
      body,
      fromMe: false,
      read: false,
      mediaType,
      mediaUrl
    },
    companyId
  });
  await ticket.update({ lastMessage: body });

  await DetectarOrigemDoLeadService(ticket.id, companyId, body);
  // Gatilho "Mensagem Recebida": automacoes da coluna do card. Best-effort
  // e barato quando a empresa nao usa o gatilho (cache por empresa).
  await RunMessageReceivedAutomationsService(ticket.id, companyId);
  await MarcarLeadOrganicoService(
    ticket.id,
    companyId,
    !!ticket.getDataValue("nasceuAgora" as any),
    body
  );
  await DistribuirAtendimentoService(
    ticket.id,
    companyId,
    !!ticket.getDataValue("nasceuAgora" as any)
  );

  await DispatchOfficialIntegration({
    whatsapp,
    ticket,
    contact,
    message: { id: msg.mid, body, fromMe: false, mediaType, mediaUrl },
    raw: msg,
    channel: "messenger",
    profileName: perfil.name
  });
};

/**
 * Processa uma `entry` do webhook (`object === "page"`):
 *   { id: "<page-id>", messaging: [{ sender, recipient, message }] }
 *
 * Sem fallback para "a única conexão cadastrada": o teste da Meta manda um id
 * de Página real, e um fallback só serviria para gravar a conversa de uma
 * empresa dentro de outra.
 */
const HandleMessengerWebhook = async (entry: any): Promise<void> => {
  const pageId = entry?.id ? String(entry.id) : "";
  const events = Array.isArray(entry?.messaging) ? entry.messaging : [];
  if (!pageId || !events.length) return;

  const whatsapp = await findMessengerConnection(pageId);
  if (!whatsapp) {
    logger.warn(
      `Webhook do Messenger recebido para a Página ${pageId} sem conexão correspondente`
    );
    return;
  }

  for (const event of events) {
    // O cliente é o `sender` na entrada e o `recipient` no eco.
    const cliente =
      event?.message?.is_echo ? event?.recipient?.id : event?.sender?.id;
    try {
      // Uma fila por conversa: duas mensagens seguidas de um lead novo criavam
      // contato e atendimento ao mesmo tempo (ver filaPorChave).
      await emFilaPorChave(`messenger:${pageId}:${cliente || "x"}`, () =>
        processarEvento(whatsapp, event)
      );
    } catch (err) {
      Sentry.captureException(err);
      logger.error(`Erro ao processar mensagem recebida do Messenger: ${err}`);
    }
  }
};

export default HandleMessengerWebhook;
