import fs from "fs";
import path from "path";
import axios from "axios";
import { extension as mimeExtension } from "mime-types";
import * as Sentry from "@sentry/node";

import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import ShowTicketService from "../TicketServices/ShowTicketService";
import Contact from "../../models/Contact";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService, {
  SOMAR_UMA_NAO_LIDA,
  MANTER_NAO_LIDAS
} from "../TicketServices/FindOrCreateTicketService";
import AcceptTicketFromPhoneReply from "../TicketServices/AcceptTicketFromPhoneReply";
import { envioUazapiEmCurso, esperarGravacaoDoEco } from "../../helpers/envioUazapiEmCurso";
import emFilaPorChave from "../../helpers/filaPorChave";
import CreateMessageService from "../MessageServices/CreateMessageService";
import isSafePublicUrl from "../../helpers/isSafePublicUrl";
import { stopUazapiPoller } from "./StartUazapiSession";
import { getGroupInfo, downloadMessageMedia } from "./uazapiApi";
import DispatchUazapiIntegration from "./DispatchUazapiIntegration";
import FotoDePerfilUazapi from "./FotoDePerfilUazapi";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";
import { deveAplicarAck } from "../../helpers/ackDaMensagem";
import DetectarOrigemDoLeadService from "../LeadOriginServices/DetectarOrigemDoLeadService";
import RunMessageReceivedAutomationsService from "../KanbanAutomationServices/RunMessageReceivedAutomationsService";
import MarcarLeadOrganicoService from "../LeadOriginServices/MarcarLeadOrganicoService";
import SaveTicketReferralService from "../TicketServices/SaveTicketReferralService";
import referralDoWhatsappWeb from "../../helpers/referralDoWhatsappWeb";
import DistribuirAtendimentoService from "../TicketDistributionServices/DistribuirAtendimentoService";
import { conexaoCaiu, conexaoVoltou } from "../WhatsappService/AvisarQuedaDeConexaoService";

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
  // Anti-SSRF: só baixa de URLs públicas (bloqueia IPs internos/metadata).
  if (!(await isSafePublicUrl(fileUrl))) {
    logger.warn(`Uazapi: URL de mídia bloqueada (SSRF): ${fileUrl}`);
    return null;
  }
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

// Converte o status textual do uazapi para a escala de ack do WhatsApp/Baileys,
// a MESMA usada pelo frontend (MessagesList: 1=relógio/pendente, 2=✓ enviado,
// 3=✓✓ entregue, 4/5=✓✓ azul lido/ouvido). O mapeamento anterior estava
// deslocado -1 (SENT→1), então uma mensagem ENVIADA aparecia com o reloginho
// de "aguardando envio" para sempre.
const mapAck = (status: string): number => {
  switch ((status || "").toUpperCase()) {
    case "SENT":
    case "SERVER_ACK":
      return 2; // ✓ enviado ao servidor
    case "DELIVERED":
    case "DELIVERY_ACK":
      return 3; // ✓✓ entregue
    case "READ":
    case "READ_ACK":
      return 4; // ✓✓ azul (lido)
    case "PLAYED":
      return 5; // áudio ouvido
    case "ERROR":
    case "FAILED":
      return 0; // falha — sem confirmação (não rebaixa via guard ack>atual)
    default:
      return 0;
  }
};

// O evento de status do uazapi pode trazer o ack como texto (status/messageStatus)
// ou como número já na escala Baileys (ack/messageAck). Cobrimos os dois.
const resolveAck = (upd: any): number => {
  const s = upd?.status ?? upd?.messageStatus ?? upd?.state;
  if (typeof s === "string" && s.trim()) return mapAck(s);
  const n = upd?.ack ?? upd?.messageAck;
  if (typeof n === "number") return n;
  if (typeof n === "string" && /^\d+$/.test(n)) return parseInt(n, 10);
  return 0;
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
    conexaoVoltou(whatsapp.id);
    await whatsapp.update({
      status: "CONNECTED",
      qrcode: "",
      session: instance?.owner || whatsapp.session || ""
    });
  } else if (st === "disconnected") {
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
    conexaoCaiu(whatsapp.id, "uazapi avisou desconexão");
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

/**
 * Nome do contato de grupo. Busca o subject via /group/info apenas quando o
 * contato do grupo ainda não existe (evita chamada à API a cada mensagem);
 * para grupos já conhecidos usa o nome atual.
 */
const resolveGroupName = async (
  whatsapp: Whatsapp,
  groupJid: string,
  number: string,
  companyId: number
): Promise<string> => {
  const existing = await Contact.findOne({ where: { number, companyId } });
  if (existing?.name) return existing.name;

  try {
    const info = await getGroupInfo(whatsapp.uazapiToken, groupJid);
    return info?.Name || info?.name || info?.subject || number;
  } catch (err) {
    logger.warn(`Uazapi getGroupInfo falhou (${groupJid}): ${err}`);
    return number;
  }
};

const handleIncomingMessage = async (
  whatsapp: Whatsapp,
  raw: any,
  chat?: any
): Promise<void> => {
  const messages = Array.isArray(raw) ? raw : [raw];

  for (const message of messages) {
    if (!message) continue;

    const chatid = String(message?.chatid || "");
    const isGroup = message?.isGroup === true || chatid.endsWith("@g.us");

    // Grupos só entram no CRM se a conexão permitir (flag importGroups). Mesmo
    // permitidos, NUNCA são encaminhados ao agente (ver dispatch no fim).
    if (isGroup && !whatsapp.importGroups) continue;

    // Identificador do contato:
    //  - privado: número do chatid (@s.whatsapp.net). @lid ainda é descartado
    //    (será tratado no Ajuste 2). O `sender` é @lid interno, não o telefone.
    //  - grupo: id do grupo (chatid @g.us).
    if (!isGroup && !chatid.includes("@s.whatsapp.net")) continue;
    const number = numberFromJid(chatid);
    if (!number) continue;

    const companyId = whatsapp.companyId;
    const fromMe = message?.fromMe === true;
    const messageId =
      message?.messageid || message?.id || `${new Date().getTime()}_uazapi`;

    // Dedup: as respostas enviadas pela API (SendTextMessageUazapi) já criam a
    // Message no CRM; o eco delas volta como fromMe pelo webhook — não recriar.
    let alreadyPersisted =
      Boolean(messageId) && Boolean(await Message.findByPk(messageId));
    // O eco pode chegar ANTES de o envio gravar a Message (corrida — ver
    // helpers/envioUazapiEmCurso). Com envio nosso em curso para este
    // contato, espera a gravação em vez de tomar o eco por resposta do celular.
    if (fromMe && !alreadyPersisted && messageId) {
      alreadyPersisted = await esperarGravacaoDoEco(
        async () => Boolean(await Message.findByPk(messageId)),
        () => envioUazapiEmCurso(whatsapp.id, number)
      );
    }

    let body = message?.text || "";
    let mediaType = "conversation";
    let mediaFileName: string | undefined;

    // Baixa a mídia para public/ só quando vamos persistir a mensagem (recebida
    // OU enviada nova). Ambas aparecem no CRM, então a mídia é necessária; no
    // eco já persistido não baixa.
    const media = resolveMedia(message?.messageType);
    if (media && !alreadyPersisted) {
      // O webhook nem sempre traz `fileURL` (na conexão 68/Leo Cell vinha
      // vazio em 100 % das mídias desde 14/09): sem ele a mensagem caía como
      // texto "" — a atendente não via a mídia e o agente respondia "😊".
      // Quando faltar, pede a URL ao uazapi (POST /message/download).
      let fileUrl: string = message?.fileURL || "";
      if (!fileUrl) {
        try {
          const dl = await downloadMessageMedia(whatsapp.uazapiToken, messageId);
          fileUrl = dl?.fileURL || "";
        } catch (err) {
          logger.warn(`Uazapi /message/download falhou (${messageId}): ${err}`);
        }
      }
      if (fileUrl) {
        const stored = await downloadAndStoreMedia(fileUrl);
        if (stored) {
          mediaFileName = stored.fileName;
          mediaType = media;
        }
      } else {
        logger.warn(
          `Uazapi: mídia ${message?.messageType} sem fileURL (${messageId}) — vai como texto vazio`
        );
      }
    }

    // Nome/identificação do contato:
    //  - grupo: nome do grupo (via /group/info, só quando o contato é novo);
    //  - privado recebido: senderName;
    //  - privado enviado (fromMe): número do DESTINATÁRIO (senderName seria o
    //    próprio dono, e o service não sobrescreve nome de contato já existente).
    let contactName: string;
    if (isGroup) {
      contactName = await resolveGroupName(whatsapp, chatid, number, companyId);
    } else {
      contactName = fromMe ? number : message?.senderName || number;
    }

    // Foto de perfil (cópia local, renovada a cada 7 dias). `undefined` não
    // mexe no que está gravado — ver FotoDePerfilUazapi.
    let profilePicUrl: string | undefined;
    if (!isGroup) {
      const existente = await Contact.findOne({
        where: { number: brazilianNumberVariants(number), companyId },
        attributes: ["profilePicUrl"]
      });
      profilePicUrl = await FotoDePerfilUazapi({
        whatsapp,
        number,
        atual: existente?.profilePicUrl,
        chat
      });
    }

    const contact = await CreateOrUpdateContactService({
      name: contactName,
      number,
      isGroup,
      companyId,
      whatsappId: whatsapp.id,
      profilePicUrl
    });

    // Para grupos, passamos o contato do grupo como `groupContact` (5º arg) para
    // o ticket ser marcado como isGroup: true.
    /*
     * Eco de um envio NOSSO que já está gravado: a mensagem já tem
     * atendimento. Passar pelo `FindOrCreateTicketService` aqui REABRIA em
     * "pending" o atendimento recém-finalizado — bastava o eco da mensagem de
     * despedida chegar depois do fechamento.
     */
    const jaGravada =
      alreadyPersisted && fromMe
        ? await Message.findByPk(messageId, { attributes: ["ticketId"] })
        : null;
    // `ShowTicketService` é o mesmo formato que o FindOrCreate devolve; se o
    // atendimento sumiu (ou é de outra empresa), cai no caminho normal.
    const ticketDoEco = jaGravada?.ticketId
      ? await ShowTicketService(jaGravada.ticketId, companyId).catch(() => null)
      : null;

    const ticket = ticketDoEco || await FindOrCreateTicketService(
      contact,
      whatsapp.id,
      // Recebida soma 1; o eco do que saiu daqui (fromMe) zera — quem
      // respondeu, leu. Passava `1` fixo nos dois casos.
      // Enviada PELA API (`wasSentByApi`: o agente de IA ou automação mandando
      // direto pela uazapi) não é gente respondendo: o contador fica.
      fromMe
        ? message?.wasSentByApi === true
          ? MANTER_NAO_LIDAS
          : 0
        : SOMAR_UMA_NAO_LIDA,
      companyId,
      isGroup ? contact : undefined
    );

    // Em grupo, prefixa o remetente no corpo (o participante vem como @lid, sem
    // contato próprio no CRM), para saber quem falou.
    const persistBody =
      isGroup && !fromMe && message?.senderName
        ? `*${message.senderName}*: ${body}`
        : body;

    // Persiste no CRM — RECEBIDAS e ENVIADAS (fromMe) — exceto o eco de um envio
    // que já gravamos (dedup por id).
    if (!alreadyPersisted) {
      await CreateMessageService({
        messageData: {
          id: messageId,
          ticketId: ticket.id,
          contactId: contact.id,
          body: persistBody,
          fromMe,
          read: fromMe,
          mediaType,
          mediaUrl: mediaFileName,
          // Enviadas (fromMe, inclusive eco de envio externo): já saíram, então
          // nascem "enviadas" (✓ = ack 2) em vez de sem confirmação (ack 0).
          // Recebidas ficam em 0 (ack só se aplica às nossas mensagens).
          ack: fromMe ? 2 : 0
        },
        companyId
      });

      await ticket.update({
        lastMessage: persistBody || (mediaFileName ? "📎 mídia" : "")
      });

      // De onde este lead veio. A landing page do cliente monta o wa.me com
      // um texto pronto ("Olá, vim do Google...") e ele chega como mensagem
      // comum — até 2026-08-19 o CRM o ignorava. A regra é a mesma nos cinco
      // canais; quem decide quais frases valem é o admin, na tela de Origem
      // dos leads. Nunca lança e não consulta o banco quando não casa.
      if (!fromMe) {
        // Anúncio Click-to-WhatsApp: no WhatsApp Web ele vem dentro da própria
        // mensagem (`externalAdReply`), não num `referral` como na Cloud API —
        // ver helpers/referralDoWhatsappWeb. Mesma porta de gravação do
        // oficial (não sobrescreve, nunca lança) e ANTES do orgânico, senão o
        // lead de anúncio levaria a etiqueta "Orgânico" na mesma mensagem.
        if (!isGroup) {
          const anuncio = referralDoWhatsappWeb(message);
          if (anuncio) await SaveTicketReferralService(ticket.id, companyId, anuncio);
        }

        await DetectarOrigemDoLeadService(ticket.id, companyId, persistBody);
        // Gatilho "Mensagem Recebida": automacoes da coluna do card. Best-effort
        // e barato quando a empresa nao usa o gatilho (cache por empresa).
        await RunMessageReceivedAutomationsService(ticket.id, companyId);

        // Sem origem nenhuma, o atendimento que ACABOU de nascer é orgânico. A
        // bandeira vem do FindOrCreateTicketService: rodar em toda mensagem
        // custaria duas consultas por mensagem para o mesmo resultado.
        await MarcarLeadOrganicoService(
          ticket.id,
          companyId,
          !!ticket.getDataValue("nasceuAgora" as any),
          persistBody
        );

        // Quem fica com este lead. Roda DEPOIS da origem e da etiqueta
        // orgânica de propósito: ele atribui o atendimento e emite socket,
        // então o card só aparece com dono quando já está classificado.
        //
        // A mesma bandeira `nasceuAgora` do orgânico: rateio é da PRIMEIRA
        // mensagem, e conversa reaberta não é redistribuída. Nunca lança.
        await DistribuirAtendimentoService(
          ticket.id,
          companyId,
          !!ticket.getDataValue("nasceuAgora" as any)
        );
      }

      // Resposta genuína do dono pelo celular (estamos dentro do
      // `!alreadyPersisted`, então não é eco de um envio nosso pela API):
      // leva o ticket para "Atendendo", o que dispara ticket.accepted e pausa
      // a IA. Sem olhar o status, na mesma régua do disparo que pausa.
      // Só em conversas privadas; grupos não têm fluxo de aceitar.
      if (fromMe && !isGroup) {
        await AcceptTicketFromPhoneReply(ticket, companyId, "uazapi");
      }
    }

    // Encaminha ao agente APENAS mensagens que NÃO são de grupo — recebidas e
    // enviadas (fromMe), inclusive o eco já persistido (o agente usa isso para
    // anti-eco / pausar só na resposta humana). Grupos nunca vão ao agente.
    // Numa fila própria do contato, sem `await`: o aviso ao agente tem
    // retentativas de 15 s, e esperá-lo aqui segurava a gravação da mensagem
    // seguinte do mesmo contato. A ordem de entrega ao agente se mantém.
    if (!isGroup) {
      emFilaPorChave(`pos-uazapi:${whatsapp.id}:${contact.id}`, () =>
        DispatchUazapiIntegration({
          whatsapp,
          ticket,
          contact: { name: contact.name, number: contact.number },
          message: {
            id: messageId,
            body,
            fromMe,
            mediaType,
            fileName: mediaFileName
          },
          raw: message
        })
      ).catch(err =>
        logger.error(`[uazapi] aviso ao agente da mensagem ${messageId}: ${err}`)
      );
    }
  }
};

const handleMessageUpdate = async (payload: any): Promise<void> => {
  const upd = payload?.message || payload?.data || payload;
  const messageId = upd?.messageid || upd?.id;
  if (!messageId) return;

  const message = await Message.findByPk(messageId);
  if (!message) return;

  const ack = resolveAck(upd);
  // Falha vence progresso e é terminal — ver helpers/ackDaMensagem. Aqui não
  // há motivo no payload: o uazapi manda só o status.
  if (deveAplicarAck(message.ack, ack)) {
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
      await handleIncomingMessage(
        whatsapp,
        getMessage(payload),
        payload?.chat || payload?.data?.chat
      );
      return;
    }
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao processar webhook uazapi (${eventType}): ${err}`);
  }
};

export default HandleUazapiWebhook;
