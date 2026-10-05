import { initWASocket } from "../../libs/wbot";
import Whatsapp from "../../models/Whatsapp";
import { wbotMessageListener } from "./wbotMessageListener";
import { getIO } from "../../libs/socket";
import wbotMonitor from "./wbotMonitor";
import { logger } from "../../utils/logger";
import * as Sentry from "@sentry/node";
import { StartUazapiSession } from "../UazapiServices/StartUazapiSession";

export const StartWhatsAppSession = async (
  whatsapp: Whatsapp,
  companyId: number
): Promise<void> => {
  // Canal uazapi (uazapiGO): gateway HTTP com conexão via QR Code no painel.
  // Cria/conecta a instância e faz polling do status até conectar.
  if (whatsapp.channel === "uazapi") {
    await StartUazapiSession(whatsapp);
    return;
  }

  // Telegram sem token (desconectado): marcar CONNECTED seria mentir.
  if (whatsapp.channel === "telegram" && !whatsapp.telegramBotToken) {
    await whatsapp.update({ status: "DISCONNECTED" });
    return;
  }

  // Messenger sem token (desconectado): marcar CONNECTED seria mentir.
  if (whatsapp.channel === "messenger" && !whatsapp.messengerPageToken) {
    await whatsapp.update({ status: "DISCONNECTED" });
    return;
  }

  // Canais baseados em token (API Oficial Meta Cloud, Hub NotificaMe,
  // iaSolution e Instagram Direct): não há sessão Baileys nem QR Code,
  // marcamos CONNECTED direto.
  if (
    whatsapp.channel === "official" ||
    whatsapp.channel === "hub" ||
    whatsapp.channel === "iasolution" ||
    whatsapp.channel === "instagram" ||
    whatsapp.channel === "telegram" ||
    whatsapp.channel === "messenger"
  ) {
    await whatsapp.update({ status: "CONNECTED", qrcode: "" });
    const ioOfficial = getIO();
    ioOfficial
      .to(`company-${whatsapp.companyId}-mainchannel`)
      .emit(`company-${whatsapp.companyId}-whatsappSession`, {
        action: "update",
        session: whatsapp
      });
    return;
  }

  await whatsapp.update({ status: "OPENING" });

  const io = getIO();
  io.to(`company-${whatsapp.companyId}-mainchannel`).emit("whatsappSession", {
    action: "update",
    session: whatsapp
  });

  try {
    const wbot = await initWASocket(whatsapp);
    wbotMessageListener(wbot, companyId);
    wbotMonitor(wbot, whatsapp, companyId);
  } catch (err) {
    Sentry.captureException(err);
    logger.error(err);
  }
};
