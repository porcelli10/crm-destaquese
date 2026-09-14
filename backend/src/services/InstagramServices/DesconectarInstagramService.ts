import axios from "axios";
import * as Sentry from "@sentry/node";

import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { GRAPH_BASE } from "./instagramApi";

/**
 * Desconecta uma conta de Instagram: desinscreve o app dos webhooks dela e
 * apaga o token.
 *
 * O botão "Desconectar" da tela de Conexões chamava `WhatsAppSessionController.remove`,
 * que só sabia derrubar sessão Baileys (`if (whatsapp.session)`). Numa conexão
 * de Instagram não há sessão: a rota respondia 200 "Session disconnected" e
 * não fazia NADA — o status seguia CONNECTED e as DMs continuavam entrando.
 * Levantado em 2026-09-14: "aperto em desconectar e não funciona".
 *
 * As duas metades importam, e nesta ordem:
 *
 * 1. **Desinscrever na Meta.** Sem isto ela continua mandando webhook, e o
 *    handler (que casa pelo `instagramUserId`) continuaria gravando as DMs
 *    numa conexão que a tela diz estar desconectada. É best-effort: o token
 *    pode já estar vencido, e um 4xx aqui não pode impedir a desconexão local.
 * 2. **Apagar o token.** É ele que envia e renova; sem ele a conexão não tem
 *    como falar com a Meta, e o job de renovação (`InstagramTokenMonitor`) a
 *    pula. `instagramUserId` e `instagramUsername` FICAM — a linha continua
 *    dizendo qual conta era, e reconectar é reautorizar a mesma conta pelo
 *    modal ("Conectar com Instagram"), que regrava tudo.
 */
const DesconectarInstagramService = async (whatsapp: Whatsapp): Promise<void> => {
  const token = whatsapp.instagramAccessToken;

  if (token) {
    try {
      await axios.delete(`${GRAPH_BASE}/me/subscribed_apps`, {
        params: { access_token: token },
        timeout: 15000
      });
      logger.info(
        `Instagram: app desinscrito dos webhooks da conta ${whatsapp.instagramUserId} (conexão ${whatsapp.id})`
      );
    } catch (err: any) {
      Sentry.captureException(err);
      logger.warn(
        `Instagram: falha ao desinscrever a conta ${whatsapp.instagramUserId} (conexão ${whatsapp.id}) — seguindo com a desconexão local: ${
          err?.response?.data ? JSON.stringify(err.response.data) : err
        }`
      );
    }
  }

  await whatsapp.update({
    status: "DISCONNECTED",
    instagramAccessToken: null,
    instagramTokenExpiresAt: null
  });
};

export default DesconectarInstagramService;
