import { QueryInterface, DataTypes } from "sequelize";

// Por que o atendimento foi finalizado.
//
// São TRÊS colunas e não uma, e cada uma responde uma pergunta diferente:
//
// - `closeReasonId` é o vínculo com a lista da empresa. É por ele que o
//   relatório filtra e agrupa — agrupar pelo texto faria uma correção de
//   digitação no cadastro rachar a barra do gráfico em duas.
// - `closeReason` é o nome COPIADO no instante do fechamento. Mesma decisão de
//   `TicketOrigins`: a origem é uma fotografia. Se o motivo for renomeado ou
//   desativado amanhã, o atendimento continua legível por si só.
// - `closeNote` é a observação livre de quem fechou, para o que a lista não
//   cobre. Ela NÃO entra em contagem nenhuma — texto livre não agrupa.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "closeReasonId", {
      type: DataTypes.INTEGER,
      references: { model: "TicketCloseReasons", key: "id" },
      onUpdate: "CASCADE",
      // SET NULL e não CASCADE: apagar um motivo não pode apagar o
      // atendimento. Na prática a rota de exclusão só desativa, mas a FK é a
      // última linha de defesa — e ela nunca deve poder derrubar um ticket.
      onDelete: "SET NULL",
      allowNull: true
    });

    await queryInterface.addColumn("Tickets", "closeReason", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.addColumn("Tickets", "closeNote", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    // O relatório agrupa por motivo dentro de uma empresa e de um período.
    await queryInterface.addIndex("Tickets", ["companyId", "closeReasonId"], {
      name: "tickets_company_close_reason"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("Tickets", "tickets_company_close_reason");
    await queryInterface.removeColumn("Tickets", "closeNote");
    await queryInterface.removeColumn("Tickets", "closeReason");
    await queryInterface.removeColumn("Tickets", "closeReasonId");
  }
};
