import AppError from "../../errors/AppError";
import Campaign from "../../models/Campaign";
import { campaignQueue } from "../../queues";

export async function RestartService(id: number, companyId: number) {
  const campaign = await Campaign.findOne({ where: { id, companyId } });

  if (!campaign) {
    throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
  }

  await campaign.update({ status: "EM_ANDAMENTO" });

  /*
   * `fromUserRestart: true` faz o ProcessCampaign recomeçar do offset 0.
   *
   * Na recuperação de crash o offset fica em `enviosJaCriados - lote` para
   * cobrir a janela entre "preparado" e "disparado". No restart manual isso
   * está errado: o CancelService REMOVEU os jobs dos contatos já preparados
   * (posições 0 a offset-1), então eles teriam CampaignShipping sem dispatch.
   * Com offset 0 o PrepareContact re-processa todos; os já entregues são
   * ignorados pela guarda de `deliveredAt`, e os que têm job ativo (nenhum
   * após cancel) também são ignorados por `jobAindaVaiRodar`.
   */
  await campaignQueue.add("ProcessCampaign", {
    id: campaign.id,
    delay: 3000,
    fromUserRestart: true
  });
}
