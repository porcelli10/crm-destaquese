import Campaign from "../../models/Campaign";
import AppError from "../../errors/AppError";
import CampaignShipping from "../../models/CampaignShipping";
import ContactList from "../../models/ContactList";
import ContactListItem from "../../models/ContactListItem";
import Whatsapp from "../../models/Whatsapp";
import CampaignChannel from "../../models/CampaignChannel";

const ShowService = async (
  id: string | number,
  companyId?: number
): Promise<Campaign> => {
  const record = await Campaign.findByPk(id, {
    include: [
      { model: CampaignShipping },
      { model: ContactList, include: [{ model: ContactListItem }] },
      { model: Whatsapp, attributes: ["id", "name"] },
      // Sem isto a tela abre a campanha e nao sabe quais canais ela tem: os
      // campos viriam vazios e um "salvar" apagaria os canais gravados.
      { model: CampaignChannel }
    ]
  });

  if (!record) {
    throw new AppError("ERR_NO_TICKETNOTE_FOUND", 404);
  }

  if (companyId !== undefined && Number(record.companyId) !== Number(companyId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return record;
};

export default ShowService;
