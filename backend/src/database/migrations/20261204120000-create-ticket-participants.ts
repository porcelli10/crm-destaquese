import { QueryInterface, DataTypes } from "sequelize";

/**
 * Participantes do atendimento (2026-12-04, pedido de cliente via Fabio).
 *
 * O dono continua sendo `Tickets.userId` (o vendedor, responsável pela
 * jornada). O participante (o técnico, por exemplo) passa a enxergar a
 * conversa, recebe o tempo real dela, pode escrever ao cliente e deixar nota
 * interna — sem virar dono e sem pausar o agente de IA.
 *
 * Uma linha por pessoa por atendimento (índice único). `ticketId`, `userId` e
 * `companyId` são CASCADE: participação de atendimento ou usuário apagado não
 * descreve mais nada. `addedById` é SET NULL: apagar quem adicionou não tira
 * o técnico da conversa.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketParticipants", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      ticketId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      addedById: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("TicketParticipants", ["ticketId", "userId"], {
      name: "ticket_participants_ticket_user",
      unique: true
    });
    // A lista de atendimentos pergunta "em quais o usuário participa".
    await queryInterface.addIndex("TicketParticipants", ["userId"], {
      name: "ticket_participants_user"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketParticipants");
  }
};
