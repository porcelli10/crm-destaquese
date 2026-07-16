import * as Sentry from "@sentry/node";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import {
  createInstance,
  connectInstance,
  getInstanceStatus,
  ensureWebhook,
  isUazapiConfigured
} from "./uazapiApi";

// Pollers ativos por whatsappId — verificam o status da instância uazapi até
// conectar (ou expirar), reemitindo o QR Code quando ele é renovado.
const pollers = new Map<number, NodeJS.Timeout>();

const POLL_INTERVAL = 4000; // 4s
const QR_REFRESH = 30000; // renova o QR a cada 30s (o WhatsApp expira o código)
const CONNECT_TIMEOUT = 3 * 60 * 1000; // desiste após 3 min

const emitSession = (whatsapp: Whatsapp): void => {
  const io = getIO();
  io.to(`company-${whatsapp.companyId}-mainchannel`).emit(
    `company-${whatsapp.companyId}-whatsappSession`,
    { action: "update", session: whatsapp }
  );
};

export const stopUazapiPoller = (whatsappId: number): void => {
  const timer = pollers.get(whatsappId);
  if (timer) {
    clearInterval(timer);
    pollers.delete(whatsappId);
  }
};

const startPoller = (whatsapp: Whatsapp, token: string): void => {
  stopUazapiPoller(whatsapp.id);

  const startedAt = Date.now();
  let lastQrAt = Date.now();

  const timer = setInterval(async () => {
    try {
      const { status, instance } = await getInstanceStatus(token);

      if (status?.connected && status?.loggedIn) {
        stopUazapiPoller(whatsapp.id);
        await whatsapp.update({
          status: "CONNECTED",
          qrcode: "",
          session: instance?.owner || whatsapp.session || ""
        });
        emitSession(whatsapp);
        logger.info(`Uazapi conectado (wpp ${whatsapp.id})`);
        return;
      }

      if (Date.now() - startedAt > CONNECT_TIMEOUT) {
        stopUazapiPoller(whatsapp.id);
        await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
        emitSession(whatsapp);
        logger.warn(`Uazapi expirou aguardando QR (wpp ${whatsapp.id})`);
        return;
      }

      // Renova o QR Code periodicamente enquanto não conecta.
      if (Date.now() - lastQrAt > QR_REFRESH) {
        lastQrAt = Date.now();
        const conn = await connectInstance(token);
        const qr = conn?.instance?.qrcode || "";
        if (qr) {
          await whatsapp.update({ status: "qrcode", qrcode: qr });
          emitSession(whatsapp);
        }
      }
    } catch (err) {
      logger.error(`Uazapi poller error (wpp ${whatsapp.id}): ${err}`);
    }
  }, POLL_INTERVAL);

  pollers.set(whatsapp.id, timer);
};

/**
 * Inicia (ou reinicia) uma conexão do canal uazapi:
 *   1. cria a instância no uazapi se ainda não existir (guarda o token);
 *   2. registra o webhook apontando para o nosso backend;
 *   3. chama /instance/connect e mostra o QR Code no painel;
 *   4. faz polling do status até conectar.
 */
export const StartUazapiSession = async (
  whatsapp: Whatsapp
): Promise<void> => {
  if (!isUazapiConfigured()) {
    logger.error(
      "UAZAPI_URL/UAZAPI_ADMIN_TOKEN não configurados — canal uazapi indisponível."
    );
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
    emitSession(whatsapp);
    return;
  }

  try {
    await whatsapp.update({ status: "OPENING", qrcode: "" });
    emitSession(whatsapp);

    let token = whatsapp.uazapiToken;

    if (!token) {
      const name = `atende_${whatsapp.companyId}_${whatsapp.id}`;
      const created = await createInstance(name);
      token = created.token;
      await whatsapp.update({
        uazapiToken: token,
        uazapiInstanceId: created.instance?.id || ""
      });
    } else {
      // A instância já existe (ex.: restart do backend). Se ela já está
      // conectada, NÃO reconecta — apenas confirma o status. Isso evita a
      // chamada desnecessária a /instance/connect (que pode retornar 429) e o
      // falso DISCONNECTED quando o servidor uazapi limita a requisição.
      try {
        const { status, instance } = await getInstanceStatus(token);
        if (status?.connected && status?.loggedIn) {
          await whatsapp.update({
            status: "CONNECTED",
            qrcode: "",
            session: instance?.owner || whatsapp.session || ""
          });
          emitSession(whatsapp);
          return;
        }
      } catch (err) {
        logger.warn(
          `Uazapi getStatus no boot falhou (wpp ${whatsapp.id}): ${err}`
        );
      }
    }

    const webhookUrl = `${process.env.BACKEND_URL}/uazapi-webhook/${whatsapp.id}`;
    await ensureWebhook(token, webhookUrl, [
      "messages",
      "connection",
      "messages_update"
    ]);

    const conn = await connectInstance(token);

    if (conn.connected && conn.loggedIn) {
      await whatsapp.update({
        status: "CONNECTED",
        qrcode: "",
        session: conn.instance?.owner || ""
      });
      emitSession(whatsapp);
      return;
    }

    const qr = conn.instance?.qrcode || "";
    await whatsapp.update({ status: "qrcode", qrcode: qr });
    emitSession(whatsapp);

    startPoller(whatsapp, token);
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`StartUazapiSession error (wpp ${whatsapp.id}): ${err}`);
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
    emitSession(whatsapp);
  }
};

export default StartUazapiSession;
