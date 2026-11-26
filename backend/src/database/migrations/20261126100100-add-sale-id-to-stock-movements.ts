import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("StockMovements", "saleId", {
      type: DataTypes.INTEGER,
      references: { model: "Sales", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
      allowNull: true,
      defaultValue: null
    });
    await queryInterface.addIndex("StockMovements", ["saleId"], { name: "stock_movements_sale" });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("StockMovements", "stock_movements_sale");
    await queryInterface.removeColumn("StockMovements", "saleId");
  }
};
