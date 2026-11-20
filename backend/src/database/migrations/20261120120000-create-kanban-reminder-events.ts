import { QueryInterface, DataTypes } from "sequelize";

/**
 * O registro do lembrete do Kanban (2026-11-20).
 *
 * Até aqui o lembrete das 17h não deixava rastro: só dava para medir o efeito
 * dele pelo horário dos movimentos de card. Esta tabela guarda o que a pessoa
 * fez com o aviso — viu (`shown`), deixou para depois (`later`), fechou
 * (`dismissed`), foi para o Kanban (`opened_kanban`), moveu um card pelo
 * próprio aviso (`moved`) — e o "ainda negociando" (`snoozed`), que tira o
 * card do aviso até a data de `until`.
 *
 * É a mesma tabela que responde "esta pessoa já viu o aviso de hoje?" para
 * quem abre o painel depois do horário.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("KanbanReminderEvents", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: true
      },
      // "shown" | "later" | "dismissed" | "opened_kanban" | "moved" | "snoozed"
      type: { type: DataTypes.STRING, allowNull: false },
      // só no "snoozed": até quando o card fica fora do aviso
      until: { type: DataTypes.DATE, allowNull: true },
      payload: { type: DataTypes.JSONB, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    // Toda FK com índice: excluir empresa/usuário/ticket sem ele varre a tabela.
    await queryInterface.addIndex("KanbanReminderEvents", ["companyId", "userId", "createdAt"], {
      name: "kanban_reminder_events_company_user"
    });
    await queryInterface.addIndex("KanbanReminderEvents", ["userId"], {
      name: "kanban_reminder_events_user"
    });
    await queryInterface.addIndex("KanbanReminderEvents", ["ticketId", "type", "until"], {
      name: "kanban_reminder_events_ticket"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("KanbanReminderEvents");
  }
};
