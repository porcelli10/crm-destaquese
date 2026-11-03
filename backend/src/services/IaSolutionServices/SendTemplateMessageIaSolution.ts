import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import {
  camposDeMidiaDoHistorico,
  MidiaDoHistorico
} from "../../helpers/midiaDoHistoricoDoTemplate";
import BuscarCorpoDoTemplateService from "../TemplateServices/BuscarCorpoDoTemplateService";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { sendIaSolutionTemplate } from "./iaSolutionApi";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";

interface Request {
  ticket: Ticket;
  templateName: string;
  languageCode: string;
  /** componentes opcionais (variáveis do corpo, etc.) */
  components?: any[];
  /** texto já renderizado do template, para exibir no histórico do CRM */
  previewBody?: string;
  /** quem está mandando — ver EnviarTemplatePeloCanal */
  autor?: AutorDaMensagem;
  /** o arquivo do cabeçalho, para o balão do histórico — ver midiaDoHistoricoDoTemplate */
  midiaDoHistorico?: MidiaDoHistorico;
}

/**
 * Envia um message template pelo canal iaSolution (Hub) e persiste o registro
 * localmente. Templates são o único tipo de mensagem que pode iniciar uma
 * conversa fora da janela de 24h. Espelha SendTemplateMessageOfficial.
 */
const SendTemplateMessageIaSolution = async ({
  ticket,
  templateName,
  languageCode,
  components,
  previewBody,
  autor,
  midiaDoHistorico
}: Request): Promise<void> => {
  // Busca a conexão completa (o ticket.whatsapp do ShowTicketService não traz
  // o token por segurança).
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  try {
    const wamid = await sendIaSolutionTemplate({
      whatsapp,
      to: ticket.contact.number,
      templateName,
      languageCode,
      components
    });

    // Mesma régua do canal oficial: o corpo vem do Hub depois do envio, e a
    // falha cai no rótulo em vez de derrubar a mensagem já entregue.
    const displayBody =
      previewBody ||
      (await BuscarCorpoDoTemplateService({
        whatsapp,
        templateName,
        languageCode,
        components
      })) ||
      `[Template enviado: ${templateName}]`;

    await CreateMessageService({
      messageData: {
        id: wamid,
        ticketId: ticket.id,
        body: displayBody,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        ...camposDeMidiaDoHistorico(midiaDoHistorico),
        ack: 1
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: displayBody });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTemplateMessageIaSolution", ticket, err);
    throw new AppError(
      // O hub às vezes devolve o erro fora do envelope da Meta; o helper cobre
      // o formato dela, e este `message` solto é o que sobra dele.
      !err?.response?.data?.error && err?.response?.data?.message
        ? `O template não foi enviado. ${err.response.data.message}`
        : motivoDaFalhaNoEnvio(err)
    );
  }
};

export default SendTemplateMessageIaSolution;
