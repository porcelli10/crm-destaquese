import { QueryInterface, DataTypes } from "sequelize";

/**
 * O envio da venda ao Google passou para a Data Manager API (2026-11-09), e ela
 * é ASSÍNCRONA: a chamada devolve só um `requestId`, e o "aceitou ou recusou o
 * clique" sai ~30 min depois em `requestStatus:retrieve`.
 *
 * - `lastRequestId`: o número do último envio, para a tela conferir;
 * - `lastRequestStatus`: o que a última conferência disse (PROCESSING,
 *   SUCCESS, PARTIAL_SUCCESS, FAILED…), com o motivo quando houve recusa.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("GoogleAdsCredentials", "lastRequestId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("GoogleAdsCredentials", "lastRequestStatus", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("GoogleAdsCredentials", "lastRequestStatus");
    await queryInterface.removeColumn("GoogleAdsCredentials", "lastRequestId");
  }
};
