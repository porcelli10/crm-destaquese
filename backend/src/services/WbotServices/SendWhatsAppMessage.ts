import { WAMessage } from "baileys";
import WALegacySocket from "baileys"
import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";

import formatBody from "../../helpers/Mustache";
import SendTextMessageOfficial from "../WABAServices/SendTextMessageOfficial";
import SendTextMessageHub from "../HubServices/SendTextMessageHub";
import SendTextMessageIaSolution from "../IaSolutionServices/SendTextMessageIaSolution";
import SendTextMessageUazapi from "../UazapiServices/SendTextMessageUazapi";
import SendTextMessageInstagram from "../InstagramServices/SendTextMessageInstagram";

interface Request {
  body: string;
  ticket: Ticket;
  quotedMsg?: Message;
}

const SendWhatsAppMessage = async ({
  body,
  ticket,
  quotedMsg
}: Request): Promise<WAMessage> => {
  // Canal oficial (Meta Cloud API): envia via Graph API e persiste localmente
  if (ticket.whatsapp?.channel === "official") {
    await SendTextMessageOfficial({ body, ticket });
    return {} as WAMessage;
  }

  // Canal Hub NotificaMe (WhatsApp/Facebook/Instagram): envia via SDK do Hub
  if (ticket.whatsapp?.channel === "hub") {
    await SendTextMessageHub({ body, ticket });
    return {} as WAMessage;
  }

  // Canal Instagram Direct nativo (Graph API da Meta)
  if (ticket.whatsapp?.channel === "instagram") {
    await SendTextMessageInstagram({ body, ticket });
    return {} as WAMessage;
  }

  // Canal iaSolution Hub (WhatsApp Cloud API): envia via API REST do iaSolution
  if (ticket.whatsapp?.channel === "iasolution") {
    await SendTextMessageIaSolution({ body, ticket });
    return {} as WAMessage;
  }

  // Canal uazapi (uazapiGO): envia via API REST do uazapi
  if (ticket.whatsapp?.channel === "uazapi") {
    await SendTextMessageUazapi({ body, ticket });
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
