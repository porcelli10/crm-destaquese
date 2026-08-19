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
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";
import { comRetentativaDeRede } from "../../helpers/retentativaDeRede";
import { mapStatusToAck } from "./ackOficial";
import { deveAplicarAck } from "../../helpers/ackDaMensagem";
import { motivoDoErroDaMeta } from "../../helpers/motivoDaFalhaNoEnvio";
import CreateMessageService from "../MessageServices/CreateMessageService";
import {
  downloadOfficialMedia,
  getOfficialMediaUrl
} from "./whatsappOfficialApi";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import DispatchAutomationWebhook from "../TicketServices/DispatchAutomationWebhook";
import AcceptTicketFromPhoneReply from "../TicketServices/AcceptTicketFromPhoneReply";
import SaveTicketReferralService from "../TicketServices/SaveTicketReferralService";
import DetectarOrigemDoLeadService from "../LeadOriginServices/DetectarOrigemDoLeadService";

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
 *
 * A retentativa é do `comRetentativaDeRede` — o porquê está lá. O que importa
 * aqui: a URL é resolvida de novo a cada tentativa, e não reaproveitada. Se a
 * anterior expirou (`ext=`, ~5 min), insistir nela falharia sempre.
 */
export const downloadAndStoreMedia = async (
  whatsapp: Whatsapp,
  mediaId: string
): Promise<string | null> =>
  comRetentativaDeRede(
    async () => {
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
    },
    { descricao: `Download da mídia oficial ${mediaId}` }
  );

/**
 * Traduz o status da Cloud API para a escala de `ack` que a CONVERSA usa.
 *
 * A escala do CRM é a do Baileys, que veio primeiro e é a que
 * `MessagesList.renderMessageAck` interpreta:
 *
 *   0 erro · 1 pendente · 2 enviada · 3 entregue · 4/5 lida
 *
 * Até 2026-08-07 este mapa devolvia um número a menos em tudo (`sent → 1`,
 * `read → 3`), e o resultado aparecia na tela como três defeitos:
 *
 *   - mensagem enviada ficava com o RELÓGIO, porque 1 é "pendente";
 *   - mensagem lida aparecia como só entregue;
 *   - e `failed → 5` pintava o tique VERDE DE LIDA numa mensagem que não
 *     chegou — o pior dos três, porque o atendente acreditava no envio.
 *
 * Escala errada não dá erro em lugar nenhum: só mente na tela.
 */
// A tradução mora em `ackOficial.ts` desde 2026-08-14, para o histórico da
// Coexistência usar exatamente a mesma — uma segunda escala repetiria o bug
// que pintava de verde mensagem recusada pela operadora.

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
        //
        // O `to` falta em parte dos echoes (16 de 136 em 24h, medido em
        // produção em 2026-08-06). Sem este guard a falha acontecia lá dentro,
        // no `rawNumber.replace` do CreateOrUpdateContactService, como um
        // TypeError que não dizia de qual echo veio — e a mensagem que o
        // atendente mandou pelo celular sumia sem deixar rastro.
        //
        // Logamos o payload inteiro porque ainda não sabemos que echo é esse; a
        // suspeita é mensagem de grupo, que a Coexistência não cobre. Só o
        // payload real vai dizer.
        //
        // `to_user_id` NÃO serve de substituto: vem como "BR.959445630501504",
        // não é telefone, e viraria um contato com número inválido.
        if (!echo.to) {
          logger.warn(
            `Coexistência: echo ${echo.id} do tipo "${echo.type}" sem destinatário (to) — ignorado. Payload: ${JSON.stringify(
              echo
            )}`
          );
          continue;
        }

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
            // 2 = enviada. O eco só existe porque a mensagem JÁ SAIU do
            // celular do atendente; nascer como 1 ("pendente") deixava o
            // relógio na tela para sempre, porque a Meta quase nunca manda
            // atualização de status para mensagem enviada pelo app.
            ack: 2,
            mediaType,
            mediaUrl,
            // Eco da Coexistência: quem digitou foi uma PESSOA, no app do
            // celular. É o único lugar do sistema onde isso é identificável —
            // e é justamente a resposta que não aparece em lugar nenhum como
            // trabalho humano, porque não passou pelo CRM.
            ...camposDoAutor(AUTOR_CELULAR)
          },
          companyId
        });

        await ticket.update({ lastMessage: body });

        logger.info(
          `Coexistência: echo ${echo.id} gravado no ticket ${ticket.id} (contato ${echo.to})`
        );

        // O atendente respondeu pelo celular: leva o ticket para "Atendendo".
        // Roda em todo echo, na mesma régua do disparo que pausa a IA logo
        // abaixo — todo `smb_message_echoes` é, por definição, mensagem
        // digitada no aparelho: a Meta não ecoa o que sai pela Cloud API.
        await AcceptTicketFromPhoneReply(ticket, companyId, "Coexistência");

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
          if (deveAplicarAck(messageToUpdate.ack, ack)) {
            // A Meta manda o motivo AQUI, e só aqui: a mensagem fora da janela
            // de 24h costuma ser ACEITA no POST (devolve wamid) e recusada
            // depois, neste webhook. Sem guardar o motivo, a tela só poderia
            // dizer "não entregue" — que não diz o que fazer a respeito.
            const motivo =
              ack === 0 ? motivoDoErroDaMeta(status.errors?.[0]) : null;

            await messageToUpdate.update({
              ack,
              ...(motivo ? { failureReason: motivo } : {})
            });

            if (ack === 0) {
              logger.warn(
                `Envio recusado pela Meta: ${status.id} — ${
                  motivo || "sem motivo no payload"
                } (payload: ${JSON.stringify(status.errors || [])})`
              );
            }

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

        // De qual anúncio veio. A Meta manda isto UMA VEZ, junto da primeira
        // mensagem de quem clicou num Click-to-WhatsApp, e não existe endpoint
        // para consultar depois — o que não for gravado agora se perde, e com
        // ele a ligação entre o anúncio pago e a conversa. Vem antes de
        // persistir a mensagem de propósito: se a mensagem falhar, a origem
        // ainda fica registrada.
        await SaveTicketReferralService(ticket.id, companyId, msg.referral);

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

        // De onde este lead veio. A landing page do cliente monta o wa.me com
        // um texto pronto ("Olá, vim do Google...") e ele chega como mensagem
        // comum — até 2026-08-19 o CRM o ignorava. A regra é a mesma nos cinco
        // canais; quem decide quais frases valem é o admin, na tela de Origem
        // dos leads. Nunca lança e não consulta o banco quando não casa.
        await DetectarOrigemDoLeadService(ticket.id, companyId, body);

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
