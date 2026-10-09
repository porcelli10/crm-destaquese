import { QueryInterface, DataTypes } from "sequelize";

/**
 * Histórico de valores/vendas do card.
 *
 * `Tickets.value` guarda só o valor ATUAL: corrigir ou relançar apaga o
 * anterior. `TicketValueHistories` guarda uma linha por lançamento, com a data
 * da venda (`valueDate`, editável) separada do instante do registro
 * (`createdAt`). `Tickets.valueAt` é o atalho da data do valor atual.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "valueAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    await queryInterface.createTable("TicketValueHistories", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      ticketId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Tickets", key: "id" },
        onDelete: "CASCADE"
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onDelete: "CASCADE"
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onDelete: "SET NULL"
      },
      value: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      previousValue: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      valueDate: { type: DataTypes.DATE, allowNull: false },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("TicketValueHistories", ["companyId", "valueDate"], {
      name: "ticket_value_histories_company_date"
    });
    await queryInterface.addIndex("TicketValueHistories", ["ticketId", "valueDate"], {
      name: "ticket_value_histories_ticket_date"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketValueHistories");
    await queryInterface.removeColumn("Tickets", "valueAt");
  }
};
