import path from "path";
import * as Sentry from "@sentry/node";

import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import Contact from "../../models/Contact";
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
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";
import {
  idDaMensagem,
  lerMensagem,
  nomeDoContato,
  rotuloDeNaoSuportada
} from "../../helpers/mensagemDoTelegram";
import { baixarArquivo, tgCall } from "./telegramApi";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");

/**
 * Foto de perfil. A URL de download do Telegram carrega o token do bot, então
 * ela NUNCA é guardada: baixamos a imagem e gravamos o endereço da cópia local.
 * Só é buscada quando o contato é novo ou ainda não tem foto — são duas chamadas
 * à API por conversa nova, e não por mensagem.
 */
const fotoDePerfil = async (
  whatsapp: Whatsapp,
  userId: number
): Promise<string | undefined> => {
  try {
    const fotos = await tgCall<{ photos: any[][] }>(
      whatsapp.telegramBotToken,
      "getUserProfilePhotos",
      { user_id: userId, limit: 1 }
    );
    const tamanhos = fotos?.photos?.[0];
    if (!tamanhos?.length) return undefined;
    const escolhida = tamanhos[Math.min(1, tamanhos.length - 1)];
    const arquivo = await baixarArquivo(
      whatsapp.telegramBotToken,
      escolhida.file_id,
      publicFolder,
      "tgpic",
      "jpg"
    );
    return arquivo
      ? `${process.env.BACKEND_URL}/public/${arquivo.fileName}`
      : undefined;
  } catch (err) {
    logger.warn(`Telegram: sem foto de perfil para ${userId}: ${err}`);
    return undefined;
  }
};

/**
 * Telegram Business: a conta Premium liga ou desliga o bot. Guardamos a
 * conexão porque é ela que autoriza o envio em nome da conta.
 */
const tratarConexaoBusiness = async (
  whatsapp: Whatsapp,
  conexao: any
): Promise<void> => {
  if (conexao.is_enabled === false) {
    // Só desliga se for a conexão que temos: outra conta desligando não pode
    // apagar a que está valendo.
    if (whatsapp.telegramBusinessConnectionId === conexao.id) {
      await whatsapp.update({
        telegramBusinessConnectionId: null,
        telegramBusinessUserId: null,
        telegramBusinessUsername: null
      });
    }
    logger.info(
      `Telegram: conta Business desconectou do bot (conexão ${whatsapp.id})`
    );
    return;
  }
  await whatsapp.update({
    telegramBusinessConnectionId: conexao.id,
    telegramBusinessUserId: String(conexao.user?.id ?? ""),
    telegramBusinessUsername:
      conexao.user?.username || conexao.user?.first_name || null
  });
  logger.info(
    `Telegram: conta Business ${
      conexao.user?.username || conexao.user?.id
    } ligada à conexão ${whatsapp.id}`
  );
};

const processarMensagem = async ({
  whatsapp,
  msg,
  business
}: {
  whatsapp: Whatsapp;
  msg: any;
  business: boolean;
}): Promise<void> => {
  const { companyId } = whatsapp;
  const chat = msg?.chat;

  // Só conversa privada. Grupo e canal não são atendimento, e o bot pode ser
  // colocado em um por engano.
  if (!chat || chat.type !== "private") {
    logger.info(
      `Telegram: chat "${chat?.type}" ignorado (conexão ${whatsapp.id})`
    );
    return;
  }

  const chatId = String(chat.id);
  const id = idDaMensagem(whatsapp.telegramBotId, chatId, msg.message_id);

  // O Telegram reentrega quando não recebe 200 a tempo.
  if (await Message.findByPk(id)) return;

  // No chat Business o `chat.id` é SEMPRE o do cliente. Se quem escreveu não é
  // o cliente, é o dono da conta (respondeu pelo app do Telegram).
  const fromMe = business && String(msg.from?.id) !== chatId;

  const conteudo = lerMensagem(msg);
  let { body } = conteudo;
  let mediaUrl: string | undefined;
  let mediaType = "conversation";

  if (conteudo.media) {
    const arquivo = await baixarArquivo(
      whatsapp.telegramBotToken,
      conteudo.media.fileId,
      publicFolder,
      "tg",
      conteudo.media.extensao
    ).catch(err => {
      logger.warn(`Telegram: falha ao baixar mídia: ${err}`);
      return null;
    });
    if (arquivo) {
      mediaUrl = arquivo.fileName;
      mediaType = conteudo.media.mediaType;
    } else if (!body) {
      body = "Mídia não disponível (acima de 20 MB ou falha no download)";
    }
  }

  if (!body && !mediaUrl) body = rotuloDeNaoSuportada(msg);

  const jaExiste = await Contact.findOne({
    where: { number: chatId, companyId },
    attributes: ["id", "profilePicUrl"]
  });
  const foto =
    !jaExiste || !jaExiste.profilePicUrl
      ? await fotoDePerfil(whatsapp, Number(chat.id))
      : undefined;

  const contact = await CreateOrUpdateContactService({
    name: nomeDoContato(fromMe ? null : msg.from, chat),
    number: chatId,
    isGroup: false,
    companyId,
    whatsappId: whatsapp.id,
    profilePicUrl: foto
  });

  // Por onde a conversa chegou, para o envio responder pelo mesmo caminho.
  const via = business
    ? msg.business_connection_id || whatsapp.telegramBusinessConnectionId
    : null;
  if ((contact.telegramBusinessConnectionId || null) !== (via || null)) {
    await Contact.update(
      { telegramBusinessConnectionId: via || null },
      { where: { id: contact.id } }
    );
  }

  const ticket = await FindOrCreateTicketService(
    contact,
    whatsapp.id,
    fromMe ? 0 : SOMAR_UMA_NAO_LIDA,
    companyId
  );

  await CreateMessageService({
    messageData: {
      id,
      ticketId: ticket.id,
      contactId: contact.id,
      body,
      fromMe,
      read: fromMe,
      // O eco do dono só existe porque a mensagem JÁ SAIU.
      ...(fromMe ? { ack: 2 } : {}),
      mediaType,
      mediaUrl,
      ...(fromMe ? camposDoAutor(AUTOR_CELULAR) : {})
    },
    companyId
  });

  await ticket.update({ lastMessage: body });

  if (fromMe) {
    await AcceptTicketFromPhoneReply(ticket, companyId, "Telegram");
    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      contact,
      message: { id, body, fromMe: true, mediaType, mediaUrl },
      raw: msg,
      source: "smb_app",
      channel: "telegram"
    });
    return;
  }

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
    message: { id, body, fromMe: false, mediaType, mediaUrl },
    raw: msg,
    channel: "telegram",
    profileName: nomeDoContato(msg.from, chat)
  });
};

const tratarEdicao = async (whatsapp: Whatsapp, msg: any): Promise<void> => {
  if (!msg?.chat || msg.chat.type !== "private") return;
  const id = idDaMensagem(whatsapp.telegramBotId, msg.chat.id, msg.message_id);
  const existente = await Message.findByPk(id);
  if (!existente) return;
  const { body } = lerMensagem(msg);
  if (body) await existente.update({ body, isEdited: true });
};

const tratarApagadas = async (
  whatsapp: Whatsapp,
  apagadas: any
): Promise<void> => {
  const chatId = apagadas?.chat?.id;
  if (!chatId || !Array.isArray(apagadas.message_ids)) return;
  for (const mid of apagadas.message_ids) {
    const m = await Message.findByPk(
      idDaMensagem(whatsapp.telegramBotId, chatId, mid)
    );
    if (m) await m.update({ isDeleted: true });
  }
};

/**
 * Processa um `Update` do Telegram. Nunca lança: o webhook já respondeu 200, e
 * um erro aqui só pode virar log — o Telegram reentregaria o mesmo update.
 */
const HandleTelegramWebhook = async (
  whatsapp: Whatsapp,
  update: any
): Promise<void> => {
  try {
    if (update.business_connection) {
      await tratarConexaoBusiness(whatsapp, update.business_connection);
    } else if (update.message) {
      await processarMensagem({
        whatsapp,
        msg: update.message,
        business: false
      });
    } else if (update.business_message) {
      await processarMensagem({
        whatsapp,
        msg: update.business_message,
        business: true
      });
    } else if (update.edited_message) {
      await tratarEdicao(whatsapp, update.edited_message);
    } else if (update.edited_business_message) {
      await tratarEdicao(whatsapp, update.edited_business_message);
    } else if (update.deleted_business_messages) {
      await tratarApagadas(whatsapp, update.deleted_business_messages);
    } else {
      logger.info(
        `Telegram: update "${Object.keys(update).find(
          k => k !== "update_id"
        )}" não tratado`
      );
    }
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`Erro ao processar update do Telegram: ${err}`);
  }
};

export default HandleTelegramWebhook;
