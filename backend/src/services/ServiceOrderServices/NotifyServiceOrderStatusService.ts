import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import ServiceOrder from "../../models/ServiceOrder";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import ResolverDestinoDaOsService from "./ResolverDestinoDaOsService";
import { renderNotificationMessage } from "./serviceOrderNotifications";
import { ShowServiceOrderNotificationsService } from "./ServiceOrderNotificationSettings";

interface Request {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
}

/**
 * Avisa o cliente por WhatsApp quando a O.S. muda de status, se a empresa tiver
 * ligado o aviso daquele status (ver ServiceOrderNotificationSettings).
 *
 * Best-effort de propósito: a mudança de status já foi gravada quando isto
 * roda, então uma falha de envio (contato sem ticket, conexão fora do ar,
 * janela de 24h fechada no canal oficial) não pode derrubar a atualização.
 *
 * ## Janela fechada: o aviso sai pelo TEMPLATE do status (2026-11-21)
 *
 * O aviso é texto livre, e no canal oficial a Meta recusa texto livre fora da
 * janela de 24h. O cliente de balcão nunca escreveu, então para ele a janela
 * está SEMPRE fechada: a mensagem ficava no histórico com cara de enviada e
 * não chegava. Medido em 30 dias: 52 de 127 avisos "serviço finalizado" não
 * entregues (World Tech 26 de 74, Oficial TI 20 de 35, Jacell 6 de 12).
 *
 * Com a janela fechada e um template configurado para o status
 * (`templateName`; o padrão de "concluído" é o `pronto_retirada` do funil
 * "Assistência técnica"), o aviso sai por ele. Template que não existe, não
 * está aprovado ou pede variável é recusado pela Meta na hora: o serviço
 * registra e cai no texto livre de antes, que é o comportamento de quem não
 * tem template nenhum.
 */
const NotifyServiceOrderStatusService = async ({
  serviceOrder,
  companyId,
  status
}: Request): Promise<void> => {
  try {
    const config = await ShowServiceOrderNotificationsService(companyId);
    const notification = config[status];

    if (!notification?.enabled) return;

    const body = renderNotificationMessage(notification.message, serviceOrder);

    if (!body) return;

    /*
     * `criarContato` fica FALSO aqui, e essa é a diferença que importa em
     * relação ao envio do PDF.
     *
     * O aviso roda sozinho a cada mudança de status. Criar contato e abrir
     * atendimento por causa disso seria um efeito que ninguém pediu ao arrastar
     * um card — e o aviso é texto livre, que a janela de 24h recusa de qualquer
     * forma num contato que nunca escreveu. Ele **procura** pelo telefone da
     * O.S., inclusive nas duas grafias do 9º dígito, e é isso que o faz alcançar
     * o cliente que já é contato: 7 dos 13 na Leo Cell, que até aqui não
     * recebiam aviso nenhum.
     */
    const destino = await ResolverDestinoDaOsService({
      serviceOrder,
      companyId,
      criarContato: false
    });

    if (!destino.ticketId) {
      logger.info(
        `[O.S. ${serviceOrder.id}] status "${status}" sem atendimento para avisar o cliente (${destino.motivo})`
      );
      return;
    }

    const ticket = await ShowTicketService(destino.ticketId, companyId);

    const canal = ticket.whatsapp?.channel;
    const templateName = (notification.templateName || "").trim();

    // Mesma régua do envio do PDF: só o canal com janela pergunta por ela.
    if (
      templateName &&
      canalTemJanela(canal) &&
      CANAIS_COM_TEMPLATE.includes(canal)
    ) {
      const ultimaEntrada = await ultimaEntradaDoTicket(ticket.id, companyId);

      if (!janelaAberta(ultimaEntrada)) {
        try {
          await EnviarTemplatePeloCanal({
            ticket,
            templateName,
            languageCode: "pt_BR",
            autor: AUTOR_SISTEMA
          });

          logger.info(
            `[O.S. ${serviceOrder.id}] aviso de status "${status}": janela fechada, enviado pelo template "${templateName}" no ticket ${destino.ticketId}`
          );
          return;
        } catch (err) {
          logger.warn(
            `[O.S. ${serviceOrder.id}] aviso de status "${status}": janela fechada e o template "${templateName}" não saiu (${err}); tentando o texto livre`
          );
        }
      }
    }

    await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });

    logger.info(
      `[O.S. ${serviceOrder.id}] aviso de status "${status}" enviado no ticket ${destino.ticketId}`
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(
      `[O.S. ${serviceOrder.id}] falha ao avisar o cliente do status "${status}": ${err}`
    );
  }
};

export default NotifyServiceOrderStatusService;
