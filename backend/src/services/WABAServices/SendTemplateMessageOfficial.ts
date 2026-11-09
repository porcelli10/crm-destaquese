import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { AutorDaMensagem, camposDoAutor } from "../../helpers/autorDaMensagem";
import {
  camposDeMidiaDoHistorico,
  MidiaDoHistorico
} from "../../helpers/midiaDoHistoricoDoTemplate";
import BuscarCorpoDoTemplateService from "../TemplateServices/BuscarCorpoDoTemplateService";
import {
  codigoDoErroDaMeta,
  motivoDaFalhaNoEnvio
} from "../../helpers/motivoDaFalhaNoEnvio";
import { sendOfficialTemplate } from "./whatsappOfficialApi";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import conexaoOficialDoTicket from "../../helpers/conexaoOficialDoTicket";

interface Request {
  ticket: Ticket;
  templateName: string;
  languageCode: string;
  /** componentes opcionais (variáveis do corpo, etc.) */
  components?: any[];
  /** texto já renderizado do template, para exibir no histórico do CRM */
  previewBody?: string;
  /** vai para `Messages.dataJson` (os cards de um carrossel) */
  dataJson?: string;
  /** quem está mandando — ver EnviarTemplatePeloCanal */
  autor?: AutorDaMensagem;
  /** o arquivo do cabeçalho, para o balão do histórico — ver midiaDoHistoricoDoTemplate */
  midiaDoHistorico?: MidiaDoHistorico;
}

/**
 * Envia um message template (Meta Cloud API) por um ticket do canal oficial e
 * persiste o registro localmente. Templates são o único tipo de mensagem que
 * pode iniciar uma conversa fora da janela de 24h.
 */
const SendTemplateMessageOfficial = async ({
  ticket,
  templateName,
  languageCode,
  components,
  previewBody,
  dataJson,
  autor,
  midiaDoHistorico
}: Request): Promise<string> => {
  // Busca a conexão completa (o ticket.whatsapp do ShowTicketService não traz
  // o token por segurança). Ticket sem conexão (histórico importado) sai pela
  // conexão oficial da empresa — ver `helpers/conexaoOficialDoTicket`.
  const whatsapp = await conexaoOficialDoTicket(ticket);

  if (!whatsapp) {
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }

  try {
    const wamid = await sendOfficialTemplate({
      whatsapp,
      to: ticket.contact.number,
      templateName,
      languageCode,
      components
    });

    // Quem chama pelo painel manda o `previewBody` pronto. A automação do
    // Kanban não tem esse campo — e é por isso que o corpo é buscado na Meta,
    // DEPOIS do envio: buscar antes atrasaria a mensagem do cliente por causa
    // do registro no CRM. O serviço não lança; falhando, sobra o rótulo, que é
    // o comportamento antigo. Ver `helpers/corpoDoTemplate`.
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
        ...(dataJson ? { dataJson } : {}),
        ack: 1
      },
      companyId: ticket.companyId
    });

    await ticket.update({ lastMessage: displayBody });

    // Encaminha para a integração n8n/webhook (best-effort)
    await DispatchOfficialIntegration({
      whatsapp,
      ticket,
      message: {
        id: wamid,
        body: displayBody,
        fromMe: true,
        ...camposDoAutor(autor),
        mediaType: "conversation"
      }
    });

    return wamid;
  } catch (err: any) {
    Sentry.captureException(err);
    logDeFalhaNoEnvio("SendTemplateMessageOfficial", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err), 400, codigoDoErroDaMeta(err));
  }
};

export default SendTemplateMessageOfficial;
