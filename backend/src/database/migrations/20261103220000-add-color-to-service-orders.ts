import { QueryInterface, DataTypes } from "sequelize";

/** A cor do aparelho na O.S. (2026-11-03, pedido do Fabio). Texto livre. */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "color", {
      type: DataTypes.STRING(60),
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "color");
  }
};
