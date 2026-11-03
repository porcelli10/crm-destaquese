import { QueryInterface, DataTypes } from "sequelize";

/**
 * Venda do Kanban entra no Caixa (2026-11-03): cada venda do card vira uma
 * receita — paga com o card na coluna de fechamento, pendente fora dela.
 *
 * `ticketId` diz de qual card veio; `saleHistoryId` diz QUAL venda (nulo = a
 * primeira venda do card; preenchido = a linha `isAdditionalSale` daquela venda
 * nova). Os dois índices únicos parciais impedem a mesma venda de virar duas
 * receitas. SET NULL nos dois: apagar o card não apaga o dinheiro do Caixa.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("FinancialEntries", "ticketId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "Tickets", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.addColumn("FinancialEntries", "saleHistoryId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "TicketValueHistories", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX financial_entries_card_primeira_venda
         ON "FinancialEntries" ("ticketId")
       WHERE "ticketId" IS NOT NULL AND "saleHistoryId" IS NULL`
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX financial_entries_card_venda_nova
         ON "FinancialEntries" ("saleHistoryId")
       WHERE "saleHistoryId" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS financial_entries_card_venda_nova`);
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS financial_entries_card_primeira_venda`);
    await queryInterface.removeColumn("FinancialEntries", "saleHistoryId");
    await queryInterface.removeColumn("FinancialEntries", "ticketId");
  }
};
