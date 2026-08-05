import { QueryInterface, DataTypes } from "sequelize";

// Devolução da venda à Meta (Conversions API para Business Messaging).
//
// Quando o card entra na coluna de fechamento com valor, mandamos um evento
// Purchase amarrado ao `ctwaClid` do anúncio que originou a conversa.
//
// As três colunas em TicketReferrals existem para DEDUPLICAR: a Meta não
// deduplica eventos de Business Messaging (está na doc dela), então o controle
// é nosso. `conversionSentAt` é a trava — gravada ANTES do envio, e limpa se o
// envio falhar, para a próxima tentativa poder tentar de novo.
//
// `metaDatasetId` em Whatsapps é cache: o dataset é criado uma vez por WABA e
// não muda. Sem o cache, cada conversão custaria uma ida à Meta só para
// descobrir um id que já sabíamos.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketReferrals", "conversionSentAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("TicketReferrals", "conversionValue", {
      type: DataTypes.FLOAT,
      allowNull: true
    });
    await queryInterface.addColumn("TicketReferrals", "conversionEventId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "metaDatasetId", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketReferrals", "conversionSentAt");
    await queryInterface.removeColumn("TicketReferrals", "conversionValue");
    await queryInterface.removeColumn("TicketReferrals", "conversionEventId");
    await queryInterface.removeColumn("Whatsapps", "metaDatasetId");
  }
};
