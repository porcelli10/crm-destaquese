import { QueryInterface, DataTypes } from "sequelize";

/**
 * Régua de lembretes da O.S. (2026-11-30, `lembretesDaOs`).
 *
 * - `retiradoEm`: o cliente levou o aparelho (para parar os lembretes de
 *   retirada). Nulo em toda O.S. antiga — a régua só olha O.S. concluída
 *   DEPOIS de ser ligada, então o passivo não vira lembrete.
 * - `abandonadoEm`: passou do prazo pronta sem retirada.
 * - `lembretesEnviados` / `ultimoLembreteEm`: quantas casas da régua do status
 *   atual já saíram; zeram quando o status muda.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "retiradoEm", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "abandonadoEm", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "lembretesEnviados", {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    });
    await queryInterface.addColumn("ServiceOrders", "ultimoLembreteEm", {
      type: DataTypes.DATE,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "ultimoLembreteEm");
    await queryInterface.removeColumn("ServiceOrders", "lembretesEnviados");
    await queryInterface.removeColumn("ServiceOrders", "abandonadoEm");
    await queryInterface.removeColumn("ServiceOrders", "retiradoEm");
  }
};
