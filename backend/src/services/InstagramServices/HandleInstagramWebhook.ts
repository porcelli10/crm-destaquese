import fs from "fs";
import path from "path";
import axios from "axios";
import { extension as mimeExtension } from "mime-types";
import { Op } from "sequelize";
import * as Sentry from "@sentry/node";

import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import emFilaPorChave from "../../helpers/filaPorChave";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import isSafePublicUrl from "../../helpers/isSafePublicUrl";
import { comRetentativaDeRede } from "../../helpers/retentativaDeRede";
import { fetchInstagramProfile } from "./instagramApi";
import DetectarOrigemDoLeadService from "../LeadOriginServices/DetectarOrigemDoLeadService";
import RunMessageReceivedAutomationsService from "../KanbanAutomationServices/RunMessageReceivedAutomationsService";
import MarcarLeadOrganicoService from "../LeadOriginServices/MarcarLeadOrganicoService";
import DistribuirAtendimentoService from "../TicketDistributionServices/DistribuirAtendimentoService";
import AcceptTicketFromPhoneReply from "../TicketServices/AcceptTicketFromPhoneReply";
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

interface MediaInfo {
  /** tipo já no vocabulário do CRM: image | video | audio | application */
  mediaType: string;
  url: string;
}

/**
 * Traduz o tipo de anexo da Meta para o que o CRM guarda em `mediaType`.
 * "share" e "story_mention" chegam como imagem/vídeo hospedados na Meta.
 */
const resolveMediaType = (attachmentType: string): string => {
  switch (attachmentType) {
    case "image":
    case "story_mention":
    case "share":
      return "image";
    case "video":
      return "video";
    case "audio":
      return "audio";
    default:
      return "application";
  }
};

/**
 * O tipo declarado pela Meta não diz se o anexo é foto ou vídeo ("story_mention"
 * e "share" podem ser os dois). Depois do download vale o mimetype do arquivo:
 * vídeo gravado como "image" aparecia quebrado no painel e, no agente de IA, a
 * leitura de imagem falhava (400 Invalid MIME type).
 */
export const mediaTypeDoArquivo = (declarado: string, mimeType?: string): string => {
  const mime = String(mimeType || "").toLowerCase();
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  return declarado;
};

/**
 * Corpo de uma menção em story SEM texto. É o mesmo marcador que o agente de IA
 * já ignora (não é pedido do cliente). Sem ele, a menção ia como mídia sem texto
 * e o agente respondia "Estou com um probleminha para ver o seu vídeo…" a quem só
 * repostou o story da loja (Py Play e HQZ, 24/11: sorteio no Instagram).
 */
export const CORPO_MENCAO_STORY = "Menção em story";

/**
 * Extrai corpo e anexo de uma mensagem recebida.
 *
 * Uma resposta a story chega com o texto em `text` e a story original em
 * `reply_to.story` — sem a menção, o atendente lê "amei!" sem saber a que se
 * refere, que é a reclamação clássica de quem atende Instagram.
 */
export const parseIncomingMessage = (
  msg: any
): { body: string; media?: MediaInfo } => {
  const text: string = msg?.text || "";

  const attachment = Array.isArray(msg?.attachments) ? msg.attachments[0] : null;
  const attachmentUrl: string | undefined = attachment?.payload?.url;

  const storyUrl = msg?.reply_to?.story?.url;
  const prefix = storyUrl ? `[resposta ao story] ` : "";

  if (attachment && attachmentUrl) {
    const corpo = `${prefix}${text}`;
    return {
      body: !corpo.trim() && attachment.type === "story_mention" ? CORPO_MENCAO_STORY : corpo,
      media: {
        mediaType: resolveMediaType(attachment.type),
        url: attachmentUrl
      }
    };
  }

  // Story respondido só com texto: o link da story vai no corpo, senão a
  // referência se perde.
  if (storyUrl && text) {
    return { body: `${prefix}${text}\n${storyUrl}` };
  }

  return { body: text };
};

/**
 * Baixa um anexo recebido e salva na pasta public. Retorna o nome do arquivo.
 *
 * Diferente do WhatsApp oficial, aqui a URL vem pronta no payload (CDN da
 * Meta, já assinada) — não há `/{media-id}` para resolver. Por vir de fora,
 * passa pelo isSafePublicUrl antes, como no canal do Hub.
 */
const downloadAndStoreMedia = async (
  url: string
): Promise<{ fileName: string; mimeType: string } | null> => {
  if (!(await isSafePublicUrl(url))) {
    logger.warn(`Instagram: URL de mídia bloqueada (SSRF): ${url}`);
    return null;
  }

  // A retentativa é a mesma do canal oficial (`comRetentativaDeRede`), e pelo
  // mesmo motivo: falha de rede aqui perde o anexo para sempre. A checagem de
  // SSRF fica FORA dela — URL recusada é decisão nossa, não falha transitória,
  // e repetir só repetiria o mesmo "não".
  return comRetentativaDeRede(
    async () => {
      const response = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 60000
      });

      const contentType = String(response.headers["content-type"] || "");
      const mimeType = contentType.split(";")[0] || "application/octet-stream";
      const ext = mimeExtension(mimeType) || "bin";
      const fileName = `${new Date().getTime()}_ig.${ext}`;

      if (!fs.existsSync(publicFolder)) {
        fs.mkdirSync(publicFolder, { recursive: true });
      }
      fs.writeFileSync(
        path.join(publicFolder, fileName),
        Buffer.from(response.data)
      );

      return { fileName, mimeType };
    },
    { descricao: `Download da mídia do Instagram (${url})` }
  );
};

/**
 * Localiza a conexão do Instagram correspondente ao evento.
 *
 * `entry.id` é procurado nos DOIS ids que a Meta devolve para a mesma conta:
 * `user_id` (o da rota de envio, em `instagramUserId`) e o app-scoped
 * (`instagramAppScopedId`). A documentação do Instagram Login não é consistente
 * sobre qual deles aparece no webhook, e errar o palpite produz exatamente a
 * falha mais cara deste canal — "conectou e não chega nada" —, que só apareceria
 * quando um cliente escrevesse.
 *
 * Sem fallback para "a única conexão cadastrada", diferente do canal oficial do
 * WhatsApp: lá o fallback existe porque o botão "Testar" da Meta manda um
 * phone_number_id fictício. Aqui o teste manda um id de conta real, e um
 * fallback só serviria para gravar a conversa de uma empresa dentro de outra.
 */
const findInstagramConnection = async (
  accountId: string
): Promise<Whatsapp | null> =>
  Whatsapp.findOne({
    where: {
      channel: "instagram",
      [Op.or]: [
        { instagramUserId: accountId },
        { instagramAppScopedId: accountId }
      ]
    }
  });

/**
 * O eco de uma mensagem que o DONO mandou pelo app do Instagram.
 *
 * Todo envio da conta volta pelo webhook como `is_echo`, sem dizer quem
 * mandou. O que separa os dois casos é o `mid`: a mensagem que o CRM enviou já
 * está no banco com esse id (SendTextMessageInstagram grava assim que a Meta
 * responde); a que veio do app não está em lugar nenhum. É a mesma leitura do
 * `smb_message_echoes` da Coexistência do WhatsApp, e o efeito é o mesmo:
 *
 * - a resposta aparece na conversa como `fromMe`, com autoria "pelo celular";
 * - o atendimento vai para Equipe (`AcceptTicketFromPhoneReply`);
 * - o agente de IA recebe o `fromMe` com `source: "smb_app"` e se pausa —
 *   sem isto ele respondia por cima de quem estava digitando no app.
 *
 * Levantado em 2026-09-14: "respondi pelo app e o agente não travou". Nada
 * chegava ao agente porque nada era gravado.
 *
 * Se o eco do envio do CRM chegar ANTES de a gravação do sender terminar, a
 * linha nasce daqui e o `upsert` do sender a sobrescreve em seguida com a
 * autoria certa — o agente, por sua vez, reconhece o próprio texto e não se
 * pausa. Nunca lança: erro ao gravar um eco não pode derrubar a entrada.
 */
const gravarEcoDoApp = async ({
  whatsapp,
  companyId,
  event,
  msg
}: {
  whatsapp: Whatsapp;
  companyId: number;
  event: any;
  msg: any;
}): Promise<void> => {
  try {
    if (msg.mid) {
      const jaGravada = await Message.findByPk(msg.mid);
      if (jaGravada) return;
    }

    // No eco, o `sender` é a própria conta — o cliente é o `recipient`.
    const igsid = event?.recipient?.id;
    if (!igsid) return;

    const { body, media } = parseIncomingMessage(msg);

    let mediaUrl: string | undefined;
    let mediaType = "conversation";

    if (media?.url) {
      const stored = await downloadAndStoreMedia(media.url);
      if (stored) {
        mediaUrl = stored.fileName;
        mediaType = mediaTypeDoArquivo(media.mediaType, stored.mimeType);
      }
    }

    if (!body && !mediaUrl) return;

    const profile = await fetchInstagramProfile(whatsapp, igsid);
    const contactName =
      profile.username ? `@${profile.username}` : profile.name || igsid;

    const contact = await CreateOrUpdateContactService({
      name: contactName,
      number: igsid,
      isGroup: false,
      companyId,
      whatsappId: whatsapp.id,
      profilePicUrl: profile.profilePic || undefined
    });

    const ticket = await FindOrCreateTicketService(
      contact,
      whatsapp.id,
      1,
      companyId
    );

    await CreateMessageService({
      messageData: {
        id: msg.mid || `${new Date().getTime()}_ig`,
        ticketId: ticket.id,
        contactId: contact.id,
        body,
        fromMe: true,
        read: true,
        // O eco só existe porque a mensagem JÁ SAIU do app; nascer "pendente"
        // deixaria o relógio na tela para sempre.
        ack: 2,
        mediaType,
        mediaUrl,
        ...camposDoAutor(AUTOR_CELULAR)
      },
      companyId
    });

    await ticket.update({ lastMessage: body });

    logger.info(
      `Instagram: eco ${msg.mid} do app gravado no ticket ${ticket.id} (contato ${igsid})`
    );

    await AcceptTicketFromPhoneReply(ticket, companyId, "Instagram");

    // Fila própria do contato, sem `await`: o aviso ao agente tem retentativas
    // de 15 s e não pode segurar a gravação da próxima mensagem.
    emFilaPorChave(`pos-instagram:${whatsapp.id}:${contact.id}`, () =>
      DispatchOfficialIntegration({
        whatsapp,
        ticket,
        contact,
        message: { id: msg.mid, body, fromMe: true, mediaType, mediaUrl },
        raw: msg,
        source: "smb_app",
        channel: "instagram"
      })
    ).catch(err =>
      logger.error(`[instagram] aviso ao agente da mensagem ${msg.mid}: ${err}`)
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao processar eco do app do Instagram: ${err}`);
  }
};

/**
 * Processa uma `entry` do webhook do Instagram (`object === "instagram"`).
 *
 * Formato (Messenger Platform, não Cloud API):
 *   { id: "<ig-account-id>", messaging: [{ sender, recipient, message }] }
 */
const HandleInstagramWebhook = async (entry: any): Promise<void> => {
  const accountId = entry?.id;
  if (!accountId) return;

  const events = Array.isArray(entry.messaging) ? entry.messaging : [];
  if (!events.length) return;

  const whatsapp = await findInstagramConnection(accountId);

  if (!whatsapp) {
    logger.warn(
      `Webhook do Instagram recebido para a conta ${accountId} sem conexão correspondente`
    );
    return;
  }

  const companyId = whatsapp.companyId;

  for (const event of events) {
    try {
      const msg = event?.message;

      // Eventos que não são mensagem (read, reaction, postback). Logamos o tipo
      // para diagnóstico e seguimos — tratar reaction como mensagem encheria a
      // conversa de linhas vazias.
      if (!msg) {
        const kind = Object.keys(event).find(
          k => !["sender", "recipient", "timestamp"].includes(k)
        );
        logger.info(`Instagram: evento "${kind || "desconhecido"}" não tratado`);
        continue;
      }

      // `is_echo` é toda mensagem que SAIU da conta — a que o próprio CRM
      // acabou de enviar (já gravada por SendTextMessageInstagram) E a que o
      // dono digitou no app do Instagram. A segunda é a resposta pelo celular,
      // e até 2026-09-14 era descartada junto com a primeira.
      if (msg.is_echo) {
        await gravarEcoDoApp({ whatsapp, companyId, event, msg });
        continue;
      }

      // A Meta reentrega o webhook quando não recebe 200 a tempo. O id da
      // Message é o próprio mid, e CreateMessageService faz upsert: sem este
      // guard, reprocessar redispararia o aviso ao agente de IA.
      if (msg.mid) {
        const alreadyStored = await Message.findByPk(msg.mid);
        if (alreadyStored) continue;
      }

      const igsid = event?.sender?.id;
      if (!igsid) continue;

      const { body, media } = parseIncomingMessage(msg);

      let mediaUrl: string | undefined;
      let mediaType = "conversation";

      if (media?.url) {
        const stored = await downloadAndStoreMedia(media.url);
        if (stored) {
          mediaUrl = stored.fileName;
          mediaType = mediaTypeDoArquivo(media.mediaType, stored.mimeType);
        }
      }

      // Mensagem sem nada aproveitável (tipo que não sabemos ler, ou anexo que
      // não baixou) viraria uma linha em branco na conversa e um body vazio indo
      // ao agente de IA. Descartamos antes de abrir contato/ticket.
      if (!body && !mediaUrl) {
        logger.warn(
          `Instagram: mensagem ${msg.mid} sem conteúdo aproveitável — ignorada. Payload: ${JSON.stringify(
            msg
          )}`
        );
        continue;
      }

      // O webhook traz só o IGSID. Sem esta consulta o contato nasceria chamado
      // pelos 17 dígitos do id.
      const profile = await fetchInstagramProfile(whatsapp, igsid);
      const contactName =
        profile.username ? `@${profile.username}` : profile.name || igsid;

      const contact = await CreateOrUpdateContactService({
        name: contactName,
        number: igsid,
        isGroup: false,
        companyId,
        whatsappId: whatsapp.id,
        profilePicUrl: profile.profilePic || undefined
      });

      const ticket = await FindOrCreateTicketService(
        contact,
        whatsapp.id,
        1,
        companyId
      );

      await CreateMessageService({
        messageData: {
          id: msg.mid || `${new Date().getTime()}_ig`,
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
        body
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

      // Fila própria do contato, sem `await`: o aviso ao agente tem retentativas
      // de 15 s e não pode segurar a gravação da próxima mensagem.
      emFilaPorChave(`pos-instagram:${whatsapp.id}:${contact.id}`, () =>
        DispatchOfficialIntegration({
          whatsapp,
          ticket,
          contact,
          message: { id: msg.mid, body, fromMe: false, mediaType, mediaUrl },
          raw: msg,
          channel: "instagram",
          profileName: profile.name
        })
      ).catch(err =>
        logger.error(`[instagram] aviso ao agente da mensagem ${msg.mid}: ${err}`)
      );
    } catch (err) {
      Sentry.captureException(err);
      logger.error(`Erro ao processar mensagem recebida do Instagram: ${err}`);
    }
  }
};

export default HandleInstagramWebhook;
