import { QueryInterface, DataTypes } from "sequelize";

/*
 * Resumo da conversa gerado por IA, guardado como HISTÓRICO: uma linha por
 * resumo. "Atualizar" acrescenta uma linha que parte do resumo anterior e das
 * mensagens novas; "Regravar" reescreve o texto de uma linha que já existe.
 *
 * É do CONTATO (cobre todos os atendimentos dele na empresa), não do ticket:
 * o atendimento reabre e o mesmo cliente volta, e o resumo precisa vir junto.
 *
 * `messagesUntil` é o instante da última mensagem lida pelo resumo — é por ele
 * que o próximo "Atualizar" sabe de onde continuar.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ContactSummaries", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // de qual atendimento foi pedido; apagar o ticket não apaga o resumo
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      summary: { type: DataTypes.TEXT, allowNull: false },
      // "gerado" | "atualizado" | "regravado" | "editado"
      kind: { type: DataTypes.STRING, allowNull: false, defaultValue: "gerado" },
      messageCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      messagesFrom: { type: DataTypes.DATE, allowNull: true },
      messagesUntil: { type: DataTypes.DATE, allowNull: true },
      model: { type: DataTypes.STRING, allowNull: true },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ContactSummaries", ["companyId", "contactId", "createdAt"], {
      name: "contact_summaries_company_contact"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ContactSummaries");
  }
};
