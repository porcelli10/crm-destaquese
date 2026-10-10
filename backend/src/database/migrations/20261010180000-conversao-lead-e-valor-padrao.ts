import { QueryInterface, DataTypes } from "sequelize";

/**
 * Conversões de volta pra Meta (10/10/2026).
 *
 * - `TicketReferrals.leadConversionSentAt`: trava do evento de AGENDAMENTO
 *   (LeadSubmitted). A Meta não deduplica Business Messaging; o controle é nosso,
 *   igual ao `conversionSentAt` da venda.
 * - `MetaConversionConfigs.defaultValue`: valor médio da venda. Card que fecha
 *   SEM valor lançado manda a venda com ele, em vez de ficar parado esperando
 *   alguém digitar (quase ninguém digita: 37 de ~1.000 na IBTECH em 30 dias).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketReferrals", "leadConversionSentAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("MetaConversionConfigs", "defaultValue", {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketReferrals", "leadConversionSentAt");
    await queryInterface.removeColumn("MetaConversionConfigs", "defaultValue");
  }
};
