import { QueryInterface, DataTypes } from "sequelize";

/**
 * Categorias das respostas rápidas (2026-09-24). Por empresa; só o admin
 * cria, renomeia e apaga.
 *
 * `QuickMessages.categoryId` é SET NULL: apagar uma categoria não pode apagar
 * as respostas dela — elas voltam para "Sem categoria".
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("QuickMessageCategories", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      name: { type: DataTypes.STRING(60), allowNull: false },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("QuickMessageCategories", ["companyId", "name"], {
      unique: true,
      name: "quick_message_categories_company_name"
    });

    await queryInterface.addColumn("QuickMessages", "categoryId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "QuickMessageCategories", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("QuickMessages", "categoryId");
    await queryInterface.dropTable("QuickMessageCategories");
  }
};
