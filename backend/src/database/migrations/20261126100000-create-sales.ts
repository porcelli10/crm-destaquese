import { QueryInterface, DataTypes } from "sequelize";

/*
 * PDV — tabelas de venda (2026-11-26).
 *
 * Sales: cabeçalho da venda.
 * SaleItems: itens (produto × quantidade × preço).
 * SalePayments: como foi pago (pode ser mais de um método por venda).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const empresa = {
      type: DataTypes.INTEGER,
      references: { model: "Companies", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
      allowNull: false
    };

    await queryInterface.createTable("Sales", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: empresa,
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      status: { type: DataTypes.STRING, allowNull: false, defaultValue: "rascunho" },
      totalValue: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      discount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      notes: { type: DataTypes.TEXT, allowNull: true },
      closedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("Sales", ["companyId"], { name: "sales_company" });
    await queryInterface.addIndex("Sales", ["companyId", "status"], { name: "sales_company_status" });
    await queryInterface.addIndex("Sales", ["companyId", "closedAt"], { name: "sales_company_closed" });

    await queryInterface.createTable("SaleItems", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      saleId: {
        type: DataTypes.INTEGER,
        references: { model: "Sales", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      productId: {
        type: DataTypes.INTEGER,
        references: { model: "Products", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "RESTRICT",
        allowNull: false
      },
      quantity: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 1 },
      unitPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      discount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("SaleItems", ["saleId"], { name: "sale_items_sale" });

    await queryInterface.createTable("SalePayments", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      saleId: {
        type: DataTypes.INTEGER,
        references: { model: "Sales", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      method: { type: DataTypes.STRING, allowNull: false },
      amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      notes: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("SalePayments", ["saleId"], { name: "sale_payments_sale" });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("SalePayments");
    await queryInterface.dropTable("SaleItems");
    await queryInterface.dropTable("Sales");
  }
};
