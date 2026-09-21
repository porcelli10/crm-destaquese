import { QueryInterface, DataTypes } from "sequelize";

/**
 * Tarefas da equipe (2026-09-21).
 *
 * Até aqui a aba Tarefas era um `localStorage` no navegador de cada pessoa:
 * nada no banco, nada no servidor, nada que outra pessoa visse ou que
 * disparasse aviso. Isto é a primeira tabela.
 *
 * - `dueAt` é o prazo (dia E hora); `notifyAt` é o instante do aviso —
 *   `dueAt - remindMinutesBefore`, calculado na gravação. É por ele que o job
 *   procura, então fica em coluna com índice em vez de ser recalculado a
 *   cada rodada sobre todas as tarefas pendentes.
 * - `notifiedAt` diz que o aviso já saiu. Sem isso, uma tarefa vencida seria
 *   avisada a cada minuto, para sempre.
 * - `ticketId` é **SET NULL**: apagar o atendimento não pode apagar a tarefa
 *   de quem a marcou — ela continua na aba Tarefas, só sem o vínculo.
 *   `userId` (responsável) idem; `createdBy` idem.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("Tasks", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      title: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "pendente"
      },
      dueAt: { type: DataTypes.DATE, allowNull: true },
      remindMinutesBefore: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      notifyAt: { type: DataTypes.DATE, allowNull: true },
      notifiedAt: { type: DataTypes.DATE, allowNull: true },
      completedAt: { type: DataTypes.DATE, allowNull: true },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      createdBy: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      ticketId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      contactId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    // O job pergunta "quem tem aviso vencido e ainda não avisado?" de minuto
    // em minuto; sem índice seria uma varredura da tabela inteira a cada vez.
    await queryInterface.addIndex("Tasks", ["notifyAt"], {
      name: "tasks_notify_at",
      where: { notifiedAt: null, status: "pendente" }
    });
    await queryInterface.addIndex("Tasks", ["companyId", "status", "dueAt"], {
      name: "tasks_company_status_due"
    });
    await queryInterface.addIndex("Tasks", ["ticketId"], {
      name: "tasks_ticket"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("Tasks");
  }
};
