import { QueryInterface, DataTypes } from "sequelize";

/**
 * O que a Digital Vox (NextBilling) pede além do TOKEN e da KEY da API.
 *
 * - `deviceId`: o `device_id` do click2call — o ID interno da linha que PAGA
 *   a ligação. É da conta da loja, não do atendente.
 * - `serverUrl`: o servidor da API. Na documentação é
 *   `https://sip1.digitalvoxtelecom.com.br`; fica numa coluna porque o
 *   NextBilling também atende em `sip.nextbilling.com.br`, e trocar de
 *   servidor não deve exigir deploy.
 *
 * O TOKEN vai em `clientId` e a KEY em `clientSecret` (cifrada) — as colunas
 * que já existiam.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("VoipIntegrations", "deviceId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("VoipIntegrations", "serverUrl", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("VoipIntegrations", "serverUrl");
    await queryInterface.removeColumn("VoipIntegrations", "deviceId");
  }
};
