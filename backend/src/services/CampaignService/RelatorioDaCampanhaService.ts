import { Op, Sequelize } from "sequelize";
import AppError from "../../errors/AppError";
import Campaign from "../../models/Campaign";
import CampaignChannel from "../../models/CampaignChannel";
import CampaignShipping from "../../models/CampaignShipping";
import ContactList from "../../models/ContactList";
import ContactListItem from "../../models/ContactListItem";
import Whatsapp from "../../models/Whatsapp";

/**
 * O relatório de UMA campanha: a campanha leve e três contagens.
 *
 * ## Por que existe (2026-10-19)
 *
 * A tela de relatório lia `GET /campaigns/:id`, que traz a lista INTEIRA e
 * todos os envios — e contava na tela. Com 10 mil contatos isso é ~1 MB e
 * meio segundo de CPU por leitura, e a tela relê durante o disparo: cada aba
 * aberta no relatório pesava no mesmo processo que estava disparando (ver o
 * incidente do Clube do Bronze no CLAUDE.md). Aqui o banco conta.
 */

/** Os canais da campanha, com o formato antigo (um canal só) como reserva. */
const canaisGravados = (campaign: any): { channel: string }[] => {
  const gravados = campaign?.channels || [];
  return gravados.length
    ? gravados
    : [{ channel: campaign?.channel || "whatsapp" }];
};

/**
 * Quantos envios a campanha deve produzir: por canal, os contatos da lista
 * que aquele canal alcança — telefone para WhatsApp e SMS, e-mail para
 * e-mail (a regra do `alcancaContato`).
 *
 * É a MESMA conta que decide se a campanha virou FINALIZADA, no motor
 * (`verifyAndFinalizeCampaign`). Uma segunda conta faria o relatório dizer
 * "10.780 de 10.780" com a campanha ainda em andamento.
 */
export const contarEnviosEsperados = async (campaign: any): Promise<number> => {
  if (!campaign?.contactListId) return 0;

  let esperados = 0;
  for (const canal of canaisGravados(campaign)) {
    const coluna = canal.channel === "email" ? "email" : "number";
    esperados += await ContactListItem.count({
      where: {
        contactListId: campaign.contactListId,
        [Op.and]: [
          { [coluna]: { [Op.not]: null } },
          Sequelize.where(Sequelize.fn("trim", Sequelize.col(coluna)), {
            [Op.ne]: ""
          })
        ]
      }
    });
  }
  return esperados;
};

export interface RelatorioDaCampanha {
  campaign: Campaign;
  esperados: number;
  entregues: number;
  falhas: number;
}

const RelatorioDaCampanhaService = async (
  id: string | number,
  companyId: number
): Promise<RelatorioDaCampanha> => {
  // A empresa entra na BUSCA: um id solto não pode abrir a campanha de outro
  // cliente do CRM.
  const campaign = await Campaign.findOne({
    where: { id, companyId },
    include: [
      { model: ContactList, as: "contactList", attributes: ["id", "name"] },
      { model: Whatsapp, as: "whatsapp", attributes: ["id", "name"] },
      { model: CampaignChannel, as: "channels" }
    ]
  });

  if (!campaign) {
    throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
  }

  const [esperados, entregues, falhas] = await Promise.all([
    contarEnviosEsperados(campaign),
    // Só envios COM contato: o órfão (item apagado da lista) não é um dos
    // esperados, e contá-lo daria mais entregues do que contatos — ou uma
    // campanha "completa" que ainda tem gente na fila. Mesma régua do
    // `verifyAndFinalizeCampaign`.
    CampaignShipping.count({
      where: {
        campaignId: campaign.id,
        contactId: { [Op.not]: null },
        deliveredAt: { [Op.not]: null }
      }
    }),
    CampaignShipping.count({
      where: {
        campaignId: campaign.id,
        contactId: { [Op.not]: null },
        deliveredAt: null,
        failedAt: { [Op.not]: null }
      }
    })
  ]);

  return { campaign, esperados, entregues, falhas };
};

export default RelatorioDaCampanhaService;
