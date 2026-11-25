import { QueryInterface, DataTypes } from "sequelize";

/**
 * Comissão do técnico na O.S. (2026-11-25).
 *
 * - Users: o % e a base (mão de obra ou total) de cada técnico. Nulo = usa o
 *   padrão da empresa (Settings.technicianCommissionRate / Base).
 * - ServiceOrders: a FOTOGRAFIA da comissão, gravada quando a O.S. é
 *   concluída — beneficiário, %, base, valor da base, valor, e o pagamento.
 * - TechnicianCommissionClosings: o "Fechar semana", uma linha por técnico
 *   por fechamento. Desfazer apaga a linha e solta as O.S.
 *
 * Nada nasce preenchido: nenhuma O.S. antiga ganha comissão pelo deploy.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Users", "technicianCommissionRate", {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true
    });
    await queryInterface.addColumn("Users", "technicianCommissionBase", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.createTable("TechnicianCommissionClosings", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      technicianId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      technicianName: { type: DataTypes.STRING, allowNull: true },
      periodStart: { type: DataTypes.DATEONLY, allowNull: false },
      periodEnd: { type: DataTypes.DATEONLY, allowNull: false },
      ordersCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      baseTotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      total: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      closedByUserId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      closedByName: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("TechnicianCommissionClosings", ["companyId", "periodStart"], {
      name: "tech_commission_closings_company_period"
    });

    await queryInterface.addColumn("ServiceOrders", "commissionUserId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "Users", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.addColumn("ServiceOrders", "commissionRate", {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionBase", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionBaseValue", {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionAmount", {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionPaidAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "commissionClosingId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "TechnicianCommissionClosings", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS service_orders_company_commission_at
         ON "ServiceOrders" ("companyId", "commissionAt")
         WHERE "commissionAt" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS service_orders_company_commission_at`
    );
    const colunas = [
      "commissionClosingId",
      "commissionPaidAt",
      "commissionAt",
      "commissionAmount",
      "commissionBaseValue",
      "commissionBase",
      "commissionRate",
      "commissionUserId"
    ];
    for (const c of colunas) {
      await queryInterface.removeColumn("ServiceOrders", c);
    }
    await queryInterface.dropTable("TechnicianCommissionClosings");
    await queryInterface.removeColumn("Users", "technicianCommissionBase");
    await queryInterface.removeColumn("Users", "technicianCommissionRate");
  }
};
