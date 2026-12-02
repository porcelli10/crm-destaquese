import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import {
  CartaoDeContato,
  contatosDaCloudApi,
  textoDoCartao,
  vcardDoCartao
} from "../../helpers/cartaoDeContato";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import {
  codigoDoErroDaMeta,
  motivoDaFalhaNoEnvio
} from "../../helpers/motivoDaFalhaNoEnvio";
import { marcarEnvioUazapi, desmarcarEnvioUazapi } from "../../helpers/envioUazapiEmCurso";
import CreateMessageService from "./CreateMessageService";
import { sendOfficialContacts } from "../WABAServices/whatsappOfficialApi";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { sendContact } from "../UazapiServices/uazapiApi";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";

interface Request {
  cartao: CartaoDeContato;
  ticket: Ticket;
  autor?: AutorDaMensagem;
}

/**
 * Manda um CARTÃO DE CONTATO pelo canal do atendimento (ver
 * helpers/cartaoDeContato). Oficial, uazapi e Baileys mandam o cartão; os
 * outros canais mandam o texto "Nome: +55…", que é o que dá para fazer neles.
 *
 * Oficial e uazapi não devolvem eco do envio: a mensagem é gravada aqui, com o
 * corpo no formato que o painel já desenha como card. No Baileys o próprio
 * listener grava o eco.
 */
const SendContactCardService = async ({ cartao, ticket, autor }: Request): Promise<void> => {
  const canal = ticket.whatsapp?.channel;
  const numero = ticket.contact.number;
  const contacts = contatosDaCloudApi(cartao);
  const corpo = JSON.stringify(contacts);

  if (canal === "official") {
    const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
    if (!whatsapp) throw new AppError("ERR_SENDING_WAPP_MSG");
    try {
      const wamid = await sendOfficialContacts({ whatsapp, to: numero, contacts });
      await CreateMessageService({
        messageData: {
          id: wamid,
          ticketId: ticket.id,
          body: corpo,
          fromMe: true,
          ...camposDoAutor(autor),
          read: true,
          mediaType: "conversation",
          ack: 1
        },
        companyId: ticket.companyId
      });
      await ticket.update({ lastMessage: `📇 ${cartao.nome}` });
      await DispatchOfficialIntegration({
        whatsapp,
        ticket,
        message: { id: wamid, body: corpo, fromMe: true, ...camposDoAutor(autor), mediaType: "conversation" }
      });
    } catch (err: any) {
      Sentry.captureException(err);
      logDeFalhaNoEnvio("SendContactCardService", ticket, err);
      throw new AppError(motivoDaFalhaNoEnvio(err), 400, codigoDoErroDaMeta(err));
    }
    return;
  }

  if (canal === "uazapi") {
    const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
    if (!whatsapp || !whatsapp.uazapiToken) throw new AppError("ERR_SENDING_WAPP_MSG");
    // Marca ANTES: o eco pode chegar antes da gravação (helpers/envioUazapiEmCurso).
    await marcarEnvioUazapi(whatsapp.id, numero);
    try {
      const r = await sendContact(whatsapp.uazapiToken, numero, cartao.nome, cartao.telefone);
      await CreateMessageService({
        messageData: {
          id: r?.messageid || r?.id || r?.message?.id || `${Date.now()}_uazapi`,
          ticketId: ticket.id,
          body: corpo,
          fromMe: true,
          ...camposDoAutor(autor),
          read: true,
          mediaType: "conversation",
          ack: 2
        },
        companyId: ticket.companyId
      });
      await ticket.update({ lastMessage: `📇 ${cartao.nome}` });
    } catch (err: any) {
      Sentry.captureException(err);
      logDeFalhaNoEnvio("SendContactCardService", ticket, err);
      throw new AppError("ERR_SENDING_WAPP_MSG");
    } finally {
      await desmarcarEnvioUazapi(whatsapp.id, numero);
    }
    return;
  }

  if (canal === "baileys" || !canal) {
    try {
      const wbot = await GetTicketWbot(ticket);
      await wbot.sendMessage(`${numero}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`, {
        contacts: { displayName: cartao.nome, contacts: [{ vcard: vcardDoCartao(cartao) }] }
      });
      await ticket.update({ lastMessage: `📇 ${cartao.nome}` });
    } catch (err) {
      Sentry.captureException(err);
      throw new AppError("ERR_SENDING_WAPP_MSG");
    }
    return;
  }

  // Instagram, Messenger, Telegram, Hub, iaSolution: sem cartão, vai o texto.
  await SendWhatsAppMessage({ body: textoDoCartao(cartao), ticket, autor });
};

export default SendContactCardService;
