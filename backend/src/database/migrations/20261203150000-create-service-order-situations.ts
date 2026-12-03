import { QueryInterface, DataTypes } from "sequelize";

/**
 * Situações de O.S. criadas pela empresa (2026-12-03, pedido do Fabio).
 *
 * Cada situação EQUIVALE a uma etapa fixa (`baseStatus`): a O.S. continua com
 * o `status` de sempre e ganha `situationId`. Aviso ao cliente, Caixa, venda,
 * comissão, prazo e lembretes leem o `status`, então nada disso muda.
 *
 * `situationId` é SET NULL: apagar a situação devolve a O.S. à etapa fixa,
 * sem perder nada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ServiceOrderSituations", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      name: { type: DataTypes.STRING(60), allowNull: false },
      color: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "#6B7280" },
      baseStatus: { type: DataTypes.STRING(30), allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("ServiceOrderSituations", ["companyId"], {
      name: "service_order_situations_company"
    });
    await queryInterface.addColumn("ServiceOrders", "situationId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "ServiceOrderSituations", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.addIndex("ServiceOrders", ["situationId"], {
      name: "service_orders_situation"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("ServiceOrders", "service_orders_situation");
    await queryInterface.removeColumn("ServiceOrders", "situationId");
    await queryInterface.dropTable("ServiceOrderSituations");
  }
};
