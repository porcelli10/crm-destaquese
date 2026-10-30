import Campaign from "../../models/Campaign";
import AppError from "../../errors/AppError";
import ContactList from "../../models/ContactList";
import Whatsapp from "../../models/Whatsapp";
import CampaignChannel from "../../models/CampaignChannel";

const ShowService = async (
  id: string | number,
  companyId?: number
): Promise<Campaign> => {
  /*
   * SEM os envios e SEM os contatos da lista.
   *
   * Os dois são `hasMany` na mesma consulta, e o Postgres devolve cada envio
   * combinado com cada contato. Na campanha 11 da Salve meu Cell (7.539
   * envios × 6.189 contatos) foram ~46,6 milhões de linhas: abrir a edição
   * dela em 30/10/2026 12:14 UTC travou o Node por ~40 s e o healthcheck
   * matou o backend — para todas as empresas.
   *
   * Quem chama esta rota é a janela de edição, que só lê os campos da
   * campanha e os canais. O progresso tem rota própria e leve
   * (`/campaigns/:id/report`). Da lista basta o nome.
   */
  const record = await Campaign.findByPk(id, {
    include: [
      { model: ContactList, attributes: ["id", "name"] },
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
