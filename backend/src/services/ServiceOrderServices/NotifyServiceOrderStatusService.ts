import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import ServiceOrder from "../../models/ServiceOrder";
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
