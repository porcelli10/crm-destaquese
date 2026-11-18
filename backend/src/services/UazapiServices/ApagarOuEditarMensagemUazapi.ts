import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { deleteMessage, editMessage, findMessage } from "./uazapiApi";

/**
 * Apagar e editar mensagem ENVIADA no canal uazapi (2026-11-18, pedido da Mac
 * Fix). A API oficial da Meta não oferece isso; a uazapi (WhatsApp Web) sim,
 * com as regras do próprio WhatsApp:
 *
 * - só mensagem NOSSA (`fromMe`);
 * - editar: só texto, e até 15 minutos depois do envio (passado isso o
 *   WhatsApp ignora a edição — recusamos antes para não fingir que editou);
 * - apagar: "apagar para todos"; o WhatsApp tem prazo próprio (cerca de 2
 *   dias) e, passado, a uazapi devolve o erro, que sobe para a tela.
 *
 * O id que a uazapi recebe é `numero:messageid`. O CRM grava só o messageid,
 * então a mensagem é procurada antes (`/message/find`) e o id completo vem do
 * registro dela — nunca montado à mão.
 */

export const PRAZO_EDICAO_MS = 15 * 60 * 1000;

/** A assinatura do painel (`*Nome:*` + quebra) no começo do corpo. */
const ASSINATURA = /^\*[^*\n]+:\*\n/;

export const textoEditado = (corpoAtual: string, novo: string): string => {
  const assinatura = (String(corpoAtual || "").match(ASSINATURA) || [""])[0];
  const limpo = String(novo || "").trim();
  if (!assinatura || limpo.startsWith(assinatura.trim())) return limpo;
  return `${assinatura}${limpo}`;
};

const carregar = async (messageId: string, companyId: number) => {
  const message = await Message.findOne({
    where: { id: messageId, companyId },
    include: [{ model: Ticket, as: "ticket", include: ["contact"] }]
  });
  if (!message) throw new AppError("Mensagem não encontrada.", 404);
  if (!message.fromMe) {
    throw new AppError("Só dá para apagar ou editar mensagem enviada pela loja.");
  }
  if (message.isDeleted) throw new AppError("Esta mensagem já foi apagada.");

  const whatsapp = await Whatsapp.findOne({
    where: { id: message.ticket?.whatsappId, companyId }
  });
  if (!whatsapp || whatsapp.channel !== "uazapi" || !whatsapp.uazapiToken) {
    throw new AppError(
      "Apagar e editar só funciona em conexão uazapi — a API oficial da Meta não permite."
    );
  }

  let registro: any;
  try {
    registro = await findMessage(whatsapp.uazapiToken, message.id);
  } catch (err: any) {
    logger.warn(`[uazapi-editar] find ${message.id}: ${err?.message}`);
  }
  if (!registro?.id) {
    throw new AppError(
      "A uazapi não encontrou esta mensagem (ela pode ter sido enviada antes da conexão atual)."
    );
  }

  return { message, whatsapp, idUazapi: String(registro.id) };
};

const motivo = (err: any): string =>
  err?.response?.data?.error ||
  err?.response?.data?.message ||
  err?.message ||
  "erro desconhecido";

export const apagarMensagemUazapi = async (
  messageId: string,
  companyId: number
): Promise<Message> => {
  const { message, whatsapp, idUazapi } = await carregar(messageId, companyId);
  try {
    await deleteMessage(whatsapp.uazapiToken, idUazapi);
  } catch (err) {
    throw new AppError(`O WhatsApp não apagou a mensagem: ${motivo(err)}`);
  }
  await message.update({ isDeleted: true });
  return message;
};

export const editarMensagemUazapi = async (
  messageId: string,
  companyId: number,
  novoTexto: string
): Promise<Message> => {
  if (!String(novoTexto || "").trim()) throw new AppError("Escreva o novo texto.");

  const { message, whatsapp, idUazapi } = await carregar(messageId, companyId);

  if (!["conversation", "extendedTextMessage", "chat"].includes(message.mediaType)) {
    throw new AppError("Só dá para editar mensagem de texto.");
  }
  if (Date.now() - new Date(message.createdAt).getTime() > PRAZO_EDICAO_MS) {
    throw new AppError(
      "O WhatsApp só permite editar até 15 minutos depois do envio."
    );
  }

  const texto = textoEditado(message.body, novoTexto);
  try {
    await editMessage(whatsapp.uazapiToken, idUazapi, texto);
  } catch (err) {
    throw new AppError(`O WhatsApp não editou a mensagem: ${motivo(err)}`);
  }
  await message.update({ body: texto, isEdited: true });

  const ticket = message.ticket;
  if (ticket) {
    const ultima = await Message.findOne({
      where: { ticketId: ticket.id, companyId },
      order: [["createdAt", "DESC"]],
      attributes: ["id"]
    });
    if (ultima?.id === message.id) await ticket.update({ lastMessage: texto });
  }

  return message;
};
