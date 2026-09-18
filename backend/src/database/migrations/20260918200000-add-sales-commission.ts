import { QueryInterface, DataTypes } from "sequelize";

/**
 * Comissão sobre a venda do card (2026-09-18).
 *
 * `Users.commissionRate` é o % de cada atendente; o padrão da empresa mora em
 * `Settings` (`salesCommissionRate`), então não precisa de coluna.
 *
 * No ticket ficam TRÊS colunas, e não só o valor: o % e o beneficiário são a
 * FOTOGRAFIA tirada no instante em que a venda fecha — mudar o % de um
 * atendente amanhã não pode reescrever a comissão de agosto (a mesma razão de
 * `Tickets.closeReason` e de `TicketOrigins`). O `commissionAmount` é
 * `value × commissionRate`, refeito quando o VALOR do card é corrigido: o
 * que congela é o percentual, não o erro de digitação.
 *
 * Tudo nulo: `NULL` quer dizer "não há comissão configurada" e é diferente de
 * zero, que seria uma comissão de R$ 0 afirmada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Users", "commissionRate", {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true
    });
    await queryInterface.addColumn("Tickets", "commissionRate", {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true
    });
    await queryInterface.addColumn("Tickets", "commissionAmount", {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    });
    await queryInterface.addColumn("Tickets", "commissionUserId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "Users", key: "id" },
      // SET NULL: apagar o usuário não pode apagar a comissão de uma venda —
      // o valor continua no relatório do mês, só sem o nome.
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tickets", "commissionUserId");
    await queryInterface.removeColumn("Tickets", "commissionAmount");
    await queryInterface.removeColumn("Tickets", "commissionRate");
    await queryInterface.removeColumn("Users", "commissionRate");
  }
};
