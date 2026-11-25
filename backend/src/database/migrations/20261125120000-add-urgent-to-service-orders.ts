import { QueryInterface, DataTypes } from "sequelize";

/**
 * "Urgente" na O.S. (2026-11-25), pedido para o Modo TV.
 *
 * Sinal da equipe, como o "Aguardando peça": destaca o cartão no quadro, na
 * lista e na TV da bancada. Nasce falso em todas as O.S. — nenhuma O.S.
 * existente vira urgente por efeito do deploy.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "urgent", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "urgent");
  }
};
