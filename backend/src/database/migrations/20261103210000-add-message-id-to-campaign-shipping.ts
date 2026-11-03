import { QueryInterface, DataTypes } from "sequelize";

/**
 * O wamid da mensagem que a campanha mandou (2026-11-03).
 *
 * A Meta ACEITA o envio (devolve wamid) e recusa DEPOIS, pelo webhook de
 * status — 131042 conta sem pagamento, 131047 janela, 131026 número. Sem este
 * vínculo o envio ficava com `deliveredAt` para sempre e a campanha 15 da CB
 * iPhones apareceu como "13 entregues" com as 13 recusadas. Com ele, o webhook
 * acha o envio e o vira falha.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("CampaignShipping", "messageId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS campaign_shipping_message_id
         ON "CampaignShipping" ("messageId") WHERE "messageId" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS campaign_shipping_message_id`
    );
    await queryInterface.removeColumn("CampaignShipping", "messageId");
  }
};
