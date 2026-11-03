import { QueryInterface, DataTypes } from "sequelize";

/**
 * Fechamento do caixa do dia (2026-11-03). Uma linha por empresa por dia: o
 * que entrou (conferido por quem fecha), o recebido em cartão, os percentuais
 * de imposto e taxa do cartão USADOS naquele dia (fotografia — mudar o padrão
 * amanhã não reescreve o fechamento de hoje), as despesas e o que sobrou.
 *
 * `systemEntradas`/`systemCartao`/`systemDespesas` guardam o que o Caixa tinha
 * lançado no instante do fechamento, para a diferença com o conferido ficar
 * visível depois.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("CashClosings", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      date: { type: DataTypes.DATEONLY, allowNull: false },
      entradas: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      cartao: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      impostoPct: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      taxaCartaoPct: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      imposto: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      taxaCartao: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      despesas: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      sobrou: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      systemEntradas: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      systemCartao: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      systemDespesas: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("CashClosings", ["companyId", "date"], {
      name: "cash_closings_company_date_unique",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("CashClosings");
  }
};
