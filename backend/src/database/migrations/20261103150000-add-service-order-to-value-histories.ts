import { QueryInterface, DataTypes, Op } from "sequelize";

/**
 * A O.S. concluída lança o total dela no card do lead (2026-11-03). A linha do
 * histórico guarda de qual O.S. veio, e o índice único é o que impede a mesma
 * O.S. de virar duas vendas (concluída, reaberta e concluída de novo; dois
 * cliques). SET NULL: apagar a O.S. não apaga a venda que ela gerou.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketValueHistories", "serviceOrderId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "ServiceOrders", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
    await queryInterface.addIndex("TicketValueHistories", ["serviceOrderId"], {
      name: "ticket_value_histories_service_order_unique",
      unique: true,
      where: { serviceOrderId: { [Op.ne]: null } } as any
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("TicketValueHistories", "ticket_value_histories_service_order_unique");
    await queryInterface.removeColumn("TicketValueHistories", "serviceOrderId");
  }
};
