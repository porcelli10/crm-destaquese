import { QueryInterface, DataTypes } from "sequelize";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("FinancialEntries", "pdvSaleId", {
      type: DataTypes.INTEGER,
      references: { model: "Sales", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
      allowNull: true,
      defaultValue: null
    });
    await queryInterface.addIndex("FinancialEntries", ["pdvSaleId"], { name: "financial_entries_pdv_sale" });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("FinancialEntries", "financial_entries_pdv_sale");
    await queryInterface.removeColumn("FinancialEntries", "pdvSaleId");
  }
};
