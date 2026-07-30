import fs from "fs";
import path from "path";
import { extension as mimeExtension } from "mime-types";
import * as Sentry from "@sentry/node";

import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import {
  downloadOfficialMedia,
  getOfficialMediaUrl
} from "./whatsappOfficialApi";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import DispatchAutomationWebhook from "../TicketServices/DispatchAutomationWebhook";
import UpdateTicketService from "../TicketServices/UpdateTicketService";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

interface MediaInfo {
  mediaType: string;
  mediaId: string;
  caption?: string;
}

/**
 * Extrai, do payload de uma mensagem recebida, o corpo textual e (se houver)
 * a referência da mídia a ser baixada.
 */
const parseIncomingMessage = (
  msg: any
): { body: string; media?: MediaInfo } => {
  switch (msg.type) {
    case "text":
      return { body: msg.text?.body || "" };
    case "button":
      return { body: msg.button?.text || "" };
    case "interactive":
      return {
        body:
          msg.interactive?.button_reply?.title ||
          msg.interactive?.list_reply?.title ||
          ""
      };
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      const payload = msg[msg.type];
      return {
        body: payload?.caption || "",
        media: {
          mediaType: msg.type === "sticker" ? "image" : msg.type,
          mediaId: payload?.id,
          caption: payload?.caption
        }
      };
    }
    case "location":
      return {
        body: `https://maps.google.com/maps?q=${msg.location?.latitude},${msg.location?.longitude}`
      };
    case "contacts":
      return { body: JSON.stringify(msg.contacts) };
    default:
      return { body: "" };
  }
};

/**
 * Baixa uma mídia recebida e salva na pasta public. Retorna o nome do arquivo.
 */
const downloadAndStoreMedia = async (
  whatsapp: Whatsapp,
  mediaId: string
): Promise<string | null> => {
  try {
    const { url, mimeType } = await getOfficialMediaUrl(whatsapp, mediaId);
    if (!url) return null;

    const buffer = await downloadOfficialMedia(whatsapp, url);
    const ext = mimeExtension(mimeType) || "bin";
    const fileName = `${new Date().getTime()}_${mediaId}.${ext}`;

    if (!fs.existsSync(publicFolder)) {
      fs.mkdirSync(publicFolder, { recursive: true });
    }
    fs.writeFileSync(path.join(publicFolder, fileName), buffer);
    return fileName;
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao baixar mídia oficial ${mediaId}: ${err}`);
    return null;
  }
};

const mapStatusToAck = (status: string): number => {
  switch (status) {
    case "sent":
      return 1;
    case "delivered":
      return 2;
    case "read":
      return 3;
    case "failed":
      return 5;
    default:
      return 0;
  }
};

/**
 * Processa um objeto `value` de uma mudança (change) do webhook oficial.
 *
 * `field === "messages"`           → mensagens recebidas + atualizações de ack.
 * `field === "smb_message_echoes"` → Coexistência: mensagens que o atendente
 *                                    enviou pelo app WhatsApp Business.
 */
const HandleOfficialWebhook = async (
  value: any,
  field = "messages"
): Promise<void> => {
  const phoneNumberId = value?.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  let whatsapp = await Whatsapp.findOne({
    where: { officialPhoneNumberId: phoneNumberId, channel: "official" }
  });

  // Fallback: o botão "Testar" do webhook na Meta envia um phone_number_id
  // fictício, que não casa com nenhuma conexão. Se existir exatamente UMA
  // conexão oficial cadastrada, usamos ela para que o teste apareça no CRM.
  if (!whatsapp) {
    const officialConnections = await Whatsapp.findAll({
      where: { channel: "official" }
    });
    if (officialConnections.length === 1) {
      whatsapp = officialConnections[0];
      logger.info(
        `Webhook oficial sem phone_number_id correspondente (${phoneNumberId}); usando a única conexão oficial (id ${whatsapp.id}) como fallback`
      );
    }
  }

  if (!whatsapp) {
    logger.warn(
      `Webhook oficial recebido para phone_number_id ${phoneNumberId} sem conexão correspondente`
    );
    return;
  }

  const companyId = whatsapp.companyId;
  const io = getIO();

  // --- Coexistência: echo das mensagens enviadas pelo app do celular ---
  if (field === "smb_message_echoes") {
    const echoes = Array.isArray(value.message_echoes)
      ? value.message_echoes
      : [];

    logger.info(
      `Coexistência: ${echoes.length} echo(s) para a conexão ${whatsapp.id} (${whatsapp.name})`
    );

    for (const echo of echoes) {
      try {
        // O echo não traz só mensagens novas: apagar ou editar uma mensagem no
        // celular também chega aqui, como um tipo próprio que referencia a
        // original. Tem que vir ANTES do guard de "já gravada" — nesses casos o
        // esperado é justamente que ela já exista.
        if (echo.type === "revoke" || echo.type === "edit") {
          const payload = echo[echo.type] || {};
          const originalId =
            payload.original_message_id || echo.original_message_id;

          const original = originalId
            ? await Message.findByPk(originalId)
            : null;

          if (!original) {
            logger.warn(
              `Coexistência: ${echo.type} para mensagem desconhecida (${originalId}) — ignorado`
            );
            continue;
          }

          if (echo.type === "revoke") {
            await original.update({ isDeleted: true });
          } else {
            const { body: newBody } = parseIncomingMessage(
              payload.message || payload
            );
            await original.update({ body: newBody, isEdited: true });
          }

          io.to(original.ticketId.toString()).emit(
            `company-${companyId}-appMessage`,
            { action: "update", message: original }
          );

          logger.info(
            `Coexistência: ${echo.type} aplicado na mensagem ${originalId}`
          );

          // Sem disparo para o agente de IA: quem sinalizou que um humano
          // assumiu foi a mensagem original, já encaminhada na hora.
          continue;
        }

        // Idempotência: a Meta reentrega o webhook quando não recebe 200 a
        // tempo. Como o id da Message é o próprio wamid e CreateMessageService
        // faz upsert, reprocessar sobrescreveria o ack já recebido e dispararia
        // de novo o aviso de "humano assumiu" para o agente de IA.
        const alreadyStored = await Message.findByPk(echo.id);
        if (alreadyStored) continue;

        const { body, media } = parseIncomingMessage(echo);

        let mediaUrl: string | undefined;
        let mediaType = "conversation";

        if (media?.mediaId) {
          const fileName = await downloadAndStoreMedia(whatsapp, media.mediaId);
          if (fileName) {
            mediaUrl = fileName;
            mediaType = media.mediaType;
          }
        }

        // Tipo que não sabemos ler (ou mídia que não baixou) viraria uma
        // mensagem em branco no meio da conversa — e um body vazio indo para o
        // agente de IA. Descartamos antes de criar contato/ticket, para não
        // abrir atendimento por causa de um echo que não tem conteúdo.
        if (!body && !mediaUrl) {
          logger.warn(
            `Coexistência: echo ${echo.id} do tipo "${echo.type}" sem conteúdo aproveitável — ignorado. Payload: ${JSON.stringify(
              echo
            )}`
          );
          continue;
        }

        // No echo, `from` é o número do próprio negócio — o cliente é o `to`.
        const contact = await CreateOrUpdateContactService({
          name: echo.to,
          number: echo.to,
          isGroup: false,
          companyId,
          whatsappId: whatsapp.id
        });

        const ticket = await FindOrCreateTicketService(
          contact,
          whatsapp.id,
          1,
          companyId
        );

        await CreateMessageService({
          messageData: {
            id: echo.id,
            ticketId: ticket.id,
            contactId: contact.id,
            body,
            fromMe: true,
            read: true,
            ack: 1,
            mediaType,
            mediaUrl
          },
          companyId
        });

        await ticket.update({ lastMessage: body });

        logger.info(
          `Coexistência: echo ${echo.id} gravado no ticket ${ticket.id} (contato ${echo.to})`
        );

        // O atendente respondeu pelo celular: aceita o ticket na hora
        // (pending → open = "atendendo"), como já fazem os canais uazapi e
        // iaSolution. Isso tira a conversa da aba Aguardando e dispara o
        // ticket.accepted, que é o evento que o agente de IA entende como
        // "humano assumiu".
        const wasPending = ticket.status === "pending";
        if (wasPending) {
          await UpdateTicketService({
            ticketData: { status: "open" },
            ticketId: ticket.id,
            companyId
          });

          // Confere no banco em vez de confiar no retorno: o
          // UpdateTicketService engolia erros e devolvia undefined, então
          // "chamei" não era o mesmo que "mudou". Se o status não virou
          // "open", o ticket fica preso em Aguardando/Suporte mesmo com o
          // atendente respondendo pelo celular — e isso precisa aparecer.
          await ticket.reload();
          if (ticket.status === "open") {
            logger.info(
              `Coexistência: ticket ${ticket.id} aceito pela resposta no celular (pending -> open)`
            );
          } else {
            logger.error(
              `Coexistência: ticket ${ticket.id} NÃO saiu de pending apesar da resposta no celular — status atual "${ticket.status}"`
            );
          }
        } else {
          logger.info(
            `Coexistência: ticket ${ticket.id} não precisou de aceite (status "${ticket.status}")`
          );
        }

        // O atendente respondeu pelo celular — um humano assumiu a conversa
        // fora do CRM. Avisamos os dois canais do agente de IA para ele pausar,
        // exatamente como faria se a resposta tivesse saído daqui.
        //
        // Não há risco de o bot responder a si mesmo: vai `fromMe: true`, e o
        // caminho de envio do próprio CRM (SendTextMessageOfficial) já dispara
        // essa mesma integração com `fromMe: true` desde sempre.
        await DispatchOfficialIntegration({
          whatsapp,
          ticket,
          contact,
          message: {
            id: echo.id,
            body,
            fromMe: true,
            mediaType,
            mediaUrl
          },
          raw: echo,
          source: "smb_app"
        });

        // Não mandamos nada pelo canal de automação aqui. O aceite acima já
        // dispara ticket.accepted, que é o evento que o agente entende como
        // "humano assumiu"; e quando o ticket já estava aberto, o agente se
        // pausa pelo fromMe do dispatch acima. Um evento próprio
        // ("ticket.human_replied") foi tentado e o agente respondeu erro a cada
        // echo — ele só trata accepted/assigned/closed/resolved.
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao processar echo de mensagem (Coexistência): ${err}`);
      }
    }

    return;
  }

  // --- Atualizações de status (ack) ---
  if (Array.isArray(value.statuses)) {
    for (const status of value.statuses) {
      try {
        const messageToUpdate = await Message.findByPk(status.id);
        if (messageToUpdate) {
          const ack = mapStatusToAck(status.status);
          if (ack > messageToUpdate.ack) {
            await messageToUpdate.update({ ack });
            io.to(messageToUpdate.ticketId.toString()).emit(
              `company-${companyId}-appMessage`,
              { action: "update", message: messageToUpdate }
            );
          }
        }
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao atualizar status oficial: ${err}`);
      }
    }
  }

  // --- Mensagens recebidas ---
  if (Array.isArray(value.messages)) {
    for (const msg of value.messages) {
      try {
        const contactInfo = value.contacts?.find(
          (c: any) => c.wa_id === msg.from
        );
        const contactName = contactInfo?.profile?.name || msg.from;

        const contact = await CreateOrUpdateContactService({
          name: contactName,
          number: msg.from,
          isGroup: false,
          companyId,
          whatsappId: whatsapp.id
        });

        const ticket = await FindOrCreateTicketService(
          contact,
          whatsapp.id,
          1,
          companyId
        );

        const { body, media } = parseIncomingMessage(msg);

        let mediaUrl: string | undefined;
        let mediaType = "conversation";

        if (media?.mediaId) {
          const fileName = await downloadAndStoreMedia(
            whatsapp,
            media.mediaId
          );
          if (fileName) {
            mediaUrl = fileName;
            mediaType = media.mediaType;
          }
        }

        await CreateMessageService({
          messageData: {
            id: msg.id,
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

        // Encaminha para a integração n8n/webhook da conexão (best-effort)
        await DispatchOfficialIntegration({
          whatsapp,
          ticket,
          contact,
          message: { id: msg.id, body, fromMe: false, mediaType, mediaUrl },
          raw: msg
        });

        // NÃO marcamos a mensagem como lida na Cloud API.
        //
        // Em Coexistência o status de leitura sincroniza com o app WhatsApp
        // Business do celular: mandar o read receipt aqui apagava o contador
        // de não-lidas da conversa no aparelho assim que o webhook chegava —
        // antes de qualquer humano (ou a IA) ter olhado. O atendente perdia a
        // conversa de vista no celular.
        //
        // O preço é o cliente não receber mais o check azul vindo do CRM
        // (fica no "entregue"). Decisão do Fabio em 2026-07-27.
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao processar mensagem oficial recebida: ${err}`);
      }
    }
  }
};

export default HandleOfficialWebhook;
