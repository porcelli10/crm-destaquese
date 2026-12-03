import { QueryInterface, DataTypes } from "sequelize";

/*
 * Aparelhos NOVOS na mesma aba dos usados, e a tabela de preços/troca
 * (2026-12-03, Fast Buy Cell). Os que já existem são usados — é o padrão.
 *
 * - `condition`: "usado" | "novo". Novo dispensa vendedor e IMEI.
 * - `warrantyPlanDays` / `warrantyNote`: a garantia escolhida no CADASTRO,
 *   sugerida na venda. `warrantyDays` continua sendo a da venda (fotografia).
 * - `DevicePrices`: preço de referência por modelo (seminovo / lacrado) e o
 *   valor que a loja paga na troca. Não é estoque: o que se vende é o que
 *   está cadastrado em UsedDevices.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("UsedDevices", "condition", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "usado"
    });
    await queryInterface.addColumn("UsedDevices", "warrantyPlanDays", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn("UsedDevices", "warrantyNote", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    await queryInterface.createTable("DevicePrices", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      kind: { type: DataTypes.STRING, allowNull: false },
      model: { type: DataTypes.STRING, allowNull: false },
      capacity: { type: DataTypes.STRING, allowNull: true },
      color: { type: DataTypes.STRING, allowNull: true },
      price: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("DevicePrices", ["companyId", "kind"], {
      name: "device_prices_company_kind"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("DevicePrices");
    await queryInterface.removeColumn("UsedDevices", "warrantyNote");
    await queryInterface.removeColumn("UsedDevices", "warrantyPlanDays");
    await queryInterface.removeColumn("UsedDevices", "condition");
  }
};
