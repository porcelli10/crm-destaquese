import { QueryInterface, DataTypes } from "sequelize";

/**
 * Carimbo do follow-up pós-venda da O.S. (2026-11-19).
 *
 * Marca que a mensagem automática de 7 dias após finalizar já saiu, para o job
 * diário (EnviarFollowupDaOsService) não repetir — mesma ideia do
 * `Contacts.lastBirthdayGreetingAt` e do carimbo da régua de cobrança. Nulo =
 * ainda não enviado.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "followupEnviadoAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "followupEnviadoAt");
  }
};
