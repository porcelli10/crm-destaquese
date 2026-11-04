import { QueryInterface, DataTypes } from "sequelize";

/**
 * Número de parcelas do pagamento no cartão de crédito (2026-11-04, pedido do
 * Erik/World Tech). Nulo = à vista ou forma de pagamento sem parcelamento; só
 * tem sentido quando `paymentMethod` é "Crédito". Quem decide se mostra é a
 * tela e o PDF; a coluna só guarda o número.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "installments", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "installments");
  }
};
