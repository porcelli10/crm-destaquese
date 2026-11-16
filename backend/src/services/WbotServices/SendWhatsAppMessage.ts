import { WAMessage } from "baileys";
import WALegacySocket from "baileys"
import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem } from "../../helpers/autorDaMensagem";

import formatBody from "../../helpers/Mustache";
import SendTextMessageOfficial from "../WABAServices/SendTextMessageOfficial";
import SendTextMessageHub from "../HubServices/SendTextMessageHub";
import SendTextMessageIaSolution from "../IaSolutionServices/SendTextMessageIaSolution";
import SendTextMessageUazapi from "../UazapiServices/SendTextMessageUazapi";
import SendTextMessageInstagram from "../InstagramServices/SendTextMessageInstagram";
import SendTextMessageTelegram from "../TelegramServices/SendTextMessageTelegram";
import SendTextMessageMessenger from "../MessengerServices/SendTextMessageMessenger";

interface Request {
  body: string;
  ticket: Ticket;
  quotedMsg?: Message;
  /**
   * Quem está mandando. Viaja daqui até o serviço que grava a `Message`, para
   * a conversa poder mostrar que aquela resposta saiu de uma pessoa e não do
   * agente de IA. Sem isso a mensagem nasce sem autoria — que é o que valia
   * para tudo até 2026-08-07.
   */
  autor?: AutorDaMensagem;
  /**
   * Opções de resposta em botões. Só o canal oficial sabe mandar; nos outros
   * a mensagem sai como texto, igual a antes. Ver SendTextMessageOfficial.
   */
  opcoes?: string[];
}

const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg,
  autor,
  opcoes
}: Request): Promise<WAMessage> => {
  /*
   * Canal oficial (Meta Cloud API): envia via Graph API e persiste localmente.
   *
   * O `quotedMsg` PRECISA passar daqui para baixo. Até 2026-08-26 ele parava
   * neste ponto — os cinco canais que não são Baileys retornavam antes da
   * linha que tratava a citação, lá embaixo. O efeito era invisível e total:
   * ZERO das mensagens da base tinham `quotedMsgId`, e o cliente nunca via a
   * qual mensagem o atendente tinha respondido.
   */
  if (ticket.whatsapp?.channel === "official") {
    await SendTextMessageOfficial({ body, ticket, autor, quotedMsg, opcoes });
    return {} as WAMessage;
  }

  // Canal Hub NotificaMe (WhatsApp/Facebook/Instagram): envia via SDK do Hub
  if (ticket.whatsapp?.channel === "hub") {
    await SendTextMessageHub({ body, ticket, autor });
    return {} as WAMessage;
  }

  // Canal Instagram Direct nativo (Graph API da Meta)
  if (ticket.whatsapp?.channel === "instagram") {
    await SendTextMessageInstagram({ body, ticket, autor });
    return {} as WAMessage;
  }

  // Canal Messenger nativo (Página do Facebook)
  if (ticket.whatsapp?.channel === "messenger") {
    await SendTextMessageMessenger({ body, ticket, autor });
    return {} as WAMessage;
  }

  // Canal Telegram (Bot API; também atende contas Premium pelo Telegram Business)
  if (ticket.whatsapp?.channel === "telegram") {
    await SendTextMessageTelegram({ body, ticket, autor });
    return {} as WAMessage;
  }

  // Canal iaSolution Hub (WhatsApp Cloud API): envia via API REST do iaSolution
  if (ticket.whatsapp?.channel === "iasolution") {
    await SendTextMessageIaSolution({ body, ticket, autor });
    return {} as WAMessage;
  }

  // Canal uazapi (uazapiGO): envia via API REST do uazapi
  if (ticket.whatsapp?.channel === "uazapi") {
    await SendTextMessageUazapi({ body, ticket, autor });
    return {} as WAMessage;
  }

  let options = {};
  const wbot = await GetTicketWbot(ticket);
  const number = `${ticket.contact.number}@${
    ticket.isGroup ? "g.us" : "s.whatsapp.net"
  }`;

  if (quotedMsg) {
      const chatMessages = await Message.findOne({
        where: {
          id: quotedMsg.id
        }
      });

      if (chatMessages) {
        const msgFound = JSON.parse(chatMessages.dataJson);

        options = {
          quoted: {
            key: msgFound.key,
            message: {
              extendedTextMessage: msgFound.message.extendedTextMessage
            }
          }
        };
      }
    
  }

  try {
    const sentMessage = await wbot.sendMessage(number,{
        text: formatBody(body, ticket.contact)
      },
      {
        ...options
      }
    );

    await ticket.update({ lastMessage: formatBody(body, ticket.contact) });
    return sentMessage;
  } catch (err) {
    Sentry.captureException(err);
    console.log(err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }
};

export default SendWhatsAppMessage;
