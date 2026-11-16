import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import Message from "../../models/Message";
import CreateMessageService from "../MessageServices/CreateMessageService";
import {
  codigoDoErroDaMeta,
  motivoDaFalhaNoEnvio
} from "../../helpers/motivoDaFalhaNoEnvio";
import { sendOfficialInteractive, sendOfficialText } from "./whatsappOfficialApi";
import {
  deveCairParaTexto,
  montarEscolhaInterativa
} from "../../helpers/escolhaInterativa";
import { logger } from "../../utils/logger";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";

interface Request {
  body: string;
  ticket: Ticket;
  /** quem está mandando — ver SendWhatsAppMessage */
  autor?: AutorDaMensagem;
  /**
   * A mensagem que esta resposta cita.
   *
   * Até 2026-08-26 ela era descartada no dispatcher: os cinco canais que não
   * são Baileys retornavam ANTES da linha que tratava a citação. Medido no
   * dia: ZERO das mensagens da base inteira tinham `quotedMsgId` — o recurso
   * de responder nunca funcionou nesta operação, que é 100% canal oficial.
   */
  quotedMsg?: Message;
  /**
   * Opções de resposta (o agente de IA perguntando a unidade): a mensagem sai
   * como botões/lista e o cliente toca em vez de digitar. Sem caber nos
   * limites da Meta, sai o texto de sempre. Ver helpers/escolhaInterativa.
   */
  opcoes?: string[];
}

/**
 * Envia uma mensagem de texto pela API Oficial (Meta Cloud API) e persiste o
 * registro localmente, pois a Cloud API não devolve "echo" das mensagens
 * enviadas (diferente do Baileys).
 */
const SendTextMessageOfficial = async ({
  body,
  ticket,
  autor,
  quotedMsg,
  opcoes
}: Request): Promise<void> => {
  // Garante que temos as credenciais da conexão carregadas
  // Busca a conexão completa (o ticket.whatsapp do ShowTicketService não traz
  // o token por segurança).
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  const formattedBody = formatBody(body, ticket.contact);

  try {
    /*
     * O id da citação é o WAMID, que aqui é a própria chave da mensagem
     * (`Messages.id` guarda o wamid no canal oficial). Não se inventa: se a
     * mensagem citada veio de outro canal ou de importação, o id não é um
     * wamid e a Meta recusaria — daí a conferência do prefixo.
     */
    const quotedWamid =
      quotedMsg?.id && String(quotedMsg.id).startsWith("wamid.")
        ? String(quotedMsg.id)
        : null;

    const comoTexto = () =>
      sendOfficialText({
        whatsapp,
        to: ticket.contact.number,
        body: formattedBody,
        quotedWamid
      });

    const interactive = opcoes?.length
      ? montarEscolhaInterativa(formattedBody, opcoes)
      : null;

    let wamid: string;
    if (interactive) {
      try {
        wamid = await sendOfficialInteractive({
          whatsapp,
          to: ticket.contact.number,
          interactive,
          quotedWamid
        });
      } catch (err: any) {
        if (!deveCairParaTexto(err)) throw err;
        logger.warn(
          `[oficial] botões recusados pela Meta (${err?.response?.data?.error?.code}) para ${ticket.contact.number} (ticket ${ticket.id}) — enviando como texto`
        );
        wamid = await comoTexto();
      }
    } else {
      wamid = await comoTexto();
    }

    await CreateMessageService({
      messageData: {
        id: wamid,
        ticketId: ticket.id,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        read: true,
        mediaType: "conversation",
        // O vínculo local, para o PAINEL desenhar a citação. Ele é gravado
        // mesmo quando o id não serve para a Meta (mensagem importada, por
        // exemplo): o cliente não vê o balão citado, mas quem está no CRM vê a
        // qual mensagem o atendente respondeu — que é melhor do que nada.
        ...(quotedMsg?.id ? { quotedMsgId: String(quotedMsg.id) } : {}),
        ack: 1
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: formattedBody });

    // Encaminha a mensagem enviada para a integração n8n/webhook (best-effort)
    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: wamid,
        body: formattedBody,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType: "conversation"
      }
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, err);
    // O motivo vai para a TELA, não só para o log: a causa mais comum é a
    // janela de 24h, e nela "verifique a página de conexões" manda o atendente
    // procurar no lugar errado. Ver helpers/motivoDaFalhaNoEnvio.
    throw new AppError(motivoDaFalhaNoEnvio(err), 400, codigoDoErroDaMeta(err));
  }
};

export default SendTextMessageOfficial;
