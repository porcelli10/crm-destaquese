import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { getWbot } from "../libs/wbot";
import DesconectarInstagramService from "../services/InstagramServices/DesconectarInstagramService";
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

  if (whatsapp.session) {
    await whatsapp.update({ status: "DISCONNECTED", session: "" });
    const wbot = getWbot(whatsapp.id);
    await wbot.logout();
  }

  return res.status(200).json({ message: "Session disconnected." });
};

export default { store, remove, update };
