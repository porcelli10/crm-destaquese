import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import ServiceOrder from "../../models/ServiceOrder";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import { resolveServiceOrderTicketId } from "./helpers";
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

    const ticketId = await resolveServiceOrderTicketId(serviceOrder, companyId);

    if (!ticketId) {
      logger.info(
        `[O.S. ${serviceOrder.id}] status "${status}" sem ticket para avisar o cliente`
      );
      return;
    }

    const ticket = await ShowTicketService(ticketId, companyId);

    await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });

    logger.info(
      `[O.S. ${serviceOrder.id}] aviso de status "${status}" enviado no ticket ${ticketId}`
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(
      `[O.S. ${serviceOrder.id}] falha ao avisar o cliente do status "${status}": ${err}`
    );
  }
};

export default NotifyServiceOrderStatusService;
