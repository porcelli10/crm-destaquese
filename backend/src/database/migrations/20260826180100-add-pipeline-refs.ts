import { QueryInterface, DataTypes } from "sequelize";

// As três pontas do pipeline: a COLUNA, o ATENDIMENTO e a CONEXÃO.
//
// `Tags.pipelineId` — de qual funil é esta coluna.
// `Tickets.pipelineId` — em qual funil este card está.
// `Whatsapps.pipelineId` — em qual funil nasce o lead que chegar por aqui.
//
// **Nulo em `Tickets` quer dizer "o pipeline padrão da empresa", e não "nenhum".**
// É o que permite esta migration não carimbar os 39 mil atendimentos que já
// existem: quem está sem pipeline continua aparecendo no quadro principal,
// exatamente onde está hoje. Só ganha valor quem for movido ou quem nascer
// depois — e a conta continua fechando porque a coluna que o card carrega já
// pertence ao pipeline principal.
//
// Nulo em `Whatsapps` é o mesmo: a conexão sem escolha usa o padrão.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const ref = {
      type: DataTypes.INTEGER,
      references: { model: "Pipelines", key: "id" },
      onUpdate: "CASCADE",
      // SET NULL nas três. Apagar um funil não pode apagar coluna, atendimento
      // nem conexão — CASCADE aqui destruiria a conversa do cliente por causa
      // de uma faxina no quadro.
      onDelete: "SET NULL",
      allowNull: true
    };

    await queryInterface.addColumn("Tags", "pipelineId", ref);
    await queryInterface.addColumn("Tickets", "pipelineId", ref);
    await queryInterface.addColumn("Whatsapps", "pipelineId", ref);

    // O quadro pergunta "quais colunas deste funil" e "quais cards deste
    // funil" a cada abertura. Sem índice, a segunda vira varredura de
    // `Tickets` — 39 mil linhas na base de hoje.
    await queryInterface.addIndex("Tags", ["pipelineId"], {
      name: "tags_pipeline_id"
    });
    await queryInterface.addIndex("Tickets", ["companyId", "pipelineId"], {
      name: "tickets_company_pipeline"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex("Tickets", "tickets_company_pipeline");
    await queryInterface.removeIndex("Tags", "tags_pipeline_id");
    await queryInterface.removeColumn("Whatsapps", "pipelineId");
    await queryInterface.removeColumn("Tickets", "pipelineId");
    await queryInterface.removeColumn("Tags", "pipelineId");
  }
};
