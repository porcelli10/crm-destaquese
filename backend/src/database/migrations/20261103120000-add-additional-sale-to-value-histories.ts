import { QueryInterface, DataTypes } from "sequelize";

/**
 * Mais de uma venda no mesmo card (2026-11-03). O atendimento é um por contato
 * por conexão e só reabre: o cliente que volta no mesmo mês cai no MESMO card,
 * e o campo de valor vinha preenchido com a venda anterior — lançar a segunda
 * apagava a primeira.
 *
 * Uma linha do histórico com `isAdditionalSale` é uma venda própria: o valor
 * dela é `value - previousValue` (o card guarda o TOTAL) e a data é
 * `valueDate`. Nasce falso em todas as linhas antigas: elas são lançamentos e
 * correções do valor único de antes.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketValueHistories", "isAdditionalSale", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketValueHistories", "isAdditionalSale");
  }
};
