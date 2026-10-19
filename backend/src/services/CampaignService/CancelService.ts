import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Campaign from "../../models/Campaign";
import CampaignShipping from "../../models/CampaignShipping";
import { campaignQueue } from "../../queues";

export async function CancelService(id: number, companyId: number) {
  const campaign = await Campaign.findOne({ where: { id, companyId } });

  if (!campaign) {
    throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
  }

  await campaign.update({ status: "CANCELADA" });

  const recordsToCancel = await CampaignShipping.findAll({
    where: {
      campaignId: campaign.id,
      jobId: { [Op.not]: null },
      deliveredAt: null
    }
  });

  const promises = [];

  /*
   * Os jobs que ja tem `jobId` saem da fila aqui. Os que ainda nao tem (o
   * preparo de cada contato) param sozinhos: o preparo e o disparo conferem o
   * status da campanha antes de agir (`campanhaParou`, em queues.ts).
   *
   * Job que ja rodou ou expirou volta NULO do Bull — ate 2026-10-19 o
   * `job.remove()` estourava ai e o cancelamento parava no meio.
   */
  for (let record of recordsToCancel) {
    const job = await campaignQueue.getJob(+record.jobId);
    if (job) promises.push(job.remove().catch(() => undefined));
  }

  await Promise.all(promises);
}
