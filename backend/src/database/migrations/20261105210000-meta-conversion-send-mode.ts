import { QueryInterface, DataTypes } from "sequelize";

/**
 * Tipo de envio por destino de conversão (05/11/2026).
 *
 * "whatsapp" = evento de conversa (business_messaging + ctwa_clid), o que já
 * existia — por isso é o padrão e nada muda para quem já usa. "crm" = evento de
 * CRM casado por telefone/e-mail em hash, para o pixel que a Meta não deixa
 * vincular à conta do WhatsApp.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("MetaConversionConfigs", "sendMode", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "whatsapp"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("MetaConversionConfigs", "sendMode");
  }
};
