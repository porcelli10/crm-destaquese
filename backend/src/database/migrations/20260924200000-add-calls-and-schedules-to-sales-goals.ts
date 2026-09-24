import { QueryInterface, DataTypes } from "sequelize";

/**
 * Metas de LIGAÇÕES e de AGENDAMENTOS (2026-09-24), ao lado das de venda.
 *
 * - ligações: cliques no botão de ligar (evento `call_requested`);
 * - agendamentos: cards que a pessoa arrastou para a coluna "Agendado"
 *   (evento `column_changed`).
 *
 * NULO = sem meta nesse número, como os outros dois alvos.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("SalesGoals", "callsTarget", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn("SalesGoals", "schedulesTarget", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("SalesGoals", "callsTarget");
    await queryInterface.removeColumn("SalesGoals", "schedulesTarget");
  }
};
