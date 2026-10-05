import * as Sentry from "@sentry/node";

import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { unsubscribePage } from "./messengerApi";

/**
 * Desconecta uma Página: desinscreve o app dos webhooks dela e apaga o token.
 *
 * As duas metades importam: sem desinscrever, a Meta continua mandando webhook
 * e o handler (que casa pelo id da Página) seguiria gravando numa conexão que a
 * tela diz estar desconectada; sem apagar o token, a conexão manteria o poder de
 * enviar. A desinscrição é best-effort — token revogado não pode impedir a
 * desconexão local. `messengerPageId` e o nome FICAM: a linha continua dizendo
 * qual Página era.
 */
const DesconectarMessengerService = async (
  whatsapp: Whatsapp
): Promise<void> => {
  if (whatsapp.messengerPageToken && whatsapp.messengerPageId) {
    try {
      await unsubscribePage(whatsapp.messengerPageId, whatsapp.messengerPageToken);
    } catch (err: any) {
      Sentry.captureException(err);
      logger.warn(
        `Messenger: falha ao desinscrever a Página ${whatsapp.messengerPageId} (conexão ${whatsapp.id}) — seguindo com a desconexão local: ${
          err?.response?.data ? JSON.stringify(err.response.data) : err?.message
        }`
      );
    }
  }

  await whatsapp.update({ status: "DISCONNECTED", messengerPageToken: null });
};

export default DesconectarMessengerService;
