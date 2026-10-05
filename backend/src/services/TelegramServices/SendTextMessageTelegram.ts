import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import formatBody from "../../helpers/Mustache";
import CreateMessageService from "../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../WABAServices/DispatchOfficialIntegration";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { motivoDoTelegram } from "../../helpers/motivoDoTelegram";
import { idDaMensagem } from "../../helpers/mensagemDoTelegram";
import { tgCall } from "./telegramApi";

interface Request {
  body: string;
  ticket: Ticket;
  autor?: AutorDaMensagem;
}

/**
 * Envia texto pelo Telegram e grava a mensagem.
 *
 * Responde pelo MESMO caminho por onde o cliente escreveu: se a última
 * mensagem veio pela conta Business, o envio leva o `business_connection_id`
 * e sai em nome da conta; senão sai como o próprio bot.
 *
 * Não há janela de 24h nem template — mas o bot só fala com quem já falou com
 * ele, e a recusa volta com a frase certa (`motivoDoTelegram`).
 */
const SendTextMessageTelegram = async ({
  body,
  ticket,
  autor
}: Request): Promise<void> => {
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp || !whatsapp.telegramBotToken) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const contato = await Contact.findByPk(ticket.contactId, {
    attributes: ["id", "name", "number", "telegramBusinessConnectionId"]
  });
  if (!contato) throw new AppError("ERR_SENDING_WAPP_MSG");

  const formattedBody = formatBody(body, ticket.contact);

  try {
    const resultado = await tgCall<{ message_id: number }>(
      whatsapp.telegramBotToken,
      "sendMessage",
      {
        chat_id: contato.number,
        text: formattedBody,
        ...(contato.telegramBusinessConnectionId
          ? { business_connection_id: contato.telegramBusinessConnectionId }
          : {})
      }
    );

    const id = idDaMensagem(
      whatsapp.telegramBotId,
      contato.number,
      resultado.message_id
    );

    await CreateMessageService({
      messageData: {
        id,
        ticketId: ticket.id,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: "conversation",
        // O Telegram não avisa entrega nem leitura a bots: "enviada" é o teto.
        ack: 2
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: formattedBody });

    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType: "conversation"
      },
      channel: "telegram"
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTextMessageTelegram", ticket, err);
    throw new AppError(motivoDoTelegram(err));
  }
};

export default SendTextMessageTelegram;
