import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { getWbot } from "../libs/wbot";
import { getIO } from "../libs/socket";
import DesconectarInstagramService from "../services/InstagramServices/DesconectarInstagramService";
import DesconectarMessengerService from "../services/MessengerServices/DesconectarMessengerService";
import { desconectarTelegram, registrarOuFalhar } from "../services/TelegramServices/TelegramConnectService";
import ShowWhatsAppService from "../services/WhatsappService/ShowWhatsAppService";
import { StartWhatsAppSession } from "../services/WbotServices/StartWhatsAppSession";
import UpdateWhatsAppService from "../services/WhatsappService/UpdateWhatsAppService";

const store = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  // Instagram desconectado não tem token: "Tentar novamente" marcaria
  // CONNECTED uma conexão que não consegue falar com a Meta. Reconectar é
  // reautorizar a conta pelo modal.
  if (whatsapp.channel === "instagram" && !whatsapp.instagramAccessToken) {
    throw new AppError(
      "Esta conta de Instagram foi desconectada. Para reconectar, abra Editar e clique em Conectar com Instagram.",
      400
    );
  }

  // Messenger desconectado não tem token da Página: reconectar é autorizar de
  // novo pelo modal.
  if (whatsapp.channel === "messenger" && !whatsapp.messengerPageToken) {
    throw new AppError(
      "Esta Página do Facebook foi desconectada. Para reconectar, abra Editar e clique em Conectar com o Facebook.",
      400
    );
  }

  // Telegram desconectado não tem token: reconectar é colar o token de novo
  // pelo modal (Editar).
  if (whatsapp.channel === "telegram") {
    if (!whatsapp.telegramBotToken) {
      throw new AppError(
        "Este bot do Telegram foi desconectado. Para reconectar, abra Editar e cole o token do bot.",
        400
      );
    }
    // Re-registra o webhook: "Tentar novamente" tem de consertar o caso em que
    // ele se perdeu (o Telegram o descarta após muitas falhas seguidas).
    await registrarOuFalhar(whatsapp);
  }

  await StartWhatsAppSession(whatsapp, companyId);

  return res.status(200).json({ message: "Starting session." });
};

const update = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const { whatsapp } = await UpdateWhatsAppService({
    whatsappId,
    companyId,
    whatsappData: { session: "" }
  });

  await StartWhatsAppSession(whatsapp, companyId);

  return res.status(200).json({ message: "Starting session." });
};

const remove = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;
  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  // Instagram não tem sessão Baileys: desconectar é desinscrever o app dos
  // webhooks da conta e apagar o token. Sem este ramo a rota respondia 200 e
  // não fazia nada.
  if (whatsapp.channel === "instagram") {
    await DesconectarInstagramService(whatsapp);
    return res.status(200).json({ message: "Session disconnected." });
  }

  // Messenger: desinscreve a Página dos webhooks e apaga o token.
  if (whatsapp.channel === "messenger") {
    await DesconectarMessengerService(whatsapp);
    return res.status(200).json({ message: "Session disconnected." });
  }

  // Telegram: tira o webhook e apaga o token.
  if (whatsapp.channel === "telegram") {
    await desconectarTelegram(whatsapp);
    return res.status(200).json({ message: "Session disconnected." });
  }

  // API oficial, Hub e iaSolution não têm sessão Baileys: o "conectado" é só o
  // status (o StartWhatsAppSession o marca CONNECTED direto). Sem este ramo a
  // rota respondia 200 e nada mudava. DISCONNECTED faz os envios pararem, e
  // "Tentar novamente" volta a CONNECTED. O token da conexão é mantido.
  if (["official", "hub", "iasolution"].includes(whatsapp.channel)) {
    await whatsapp.update({ status: "DISCONNECTED", qrcode: "" });
    getIO()
      .to(`company-${whatsapp.companyId}-mainchannel`)
      .emit(`company-${whatsapp.companyId}-whatsappSession`, {
        action: "update",
        session: whatsapp
      });
    return res.status(200).json({ message: "Session disconnected." });
  }

  if (whatsapp.session) {
    await whatsapp.update({ status: "DISCONNECTED", session: "" });
    const wbot = getWbot(whatsapp.id);
    await wbot.logout();
  }

  return res.status(200).json({ message: "Session disconnected." });
};

export default { store, remove, update };
