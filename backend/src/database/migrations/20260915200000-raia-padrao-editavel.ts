import { QueryInterface, DataTypes } from "sequelize";

/**
 * A raia "Em aberto" do Kanban passa a ter nome, cor e automações — por funil.
 *
 * Ela continua NÃO sendo uma etiqueta: é onde fica o card sem coluna
 * (`tagId` nulo em toda parte). Virar etiqueta de verdade obrigaria a
 * vincular os ~39 mil atendimentos sem coluna a ela, a fazer todo ticket
 * novo nascer com a tag, e a reescrever cada ponto que hoje entende "sem
 * coluna" — quadro, APIs, roleta, guarda dos fechados. Decisão do Fabio em
 * 2026-09-15: nome, cor e automações; a mecânica fica.
 *
 * - `Pipelines.defaultLaneName` / `defaultLaneColor`: NULO = o padrão da tela
 *   ("Em aberto", na cor de sempre). Não há backfill: os funis existentes
 *   continuam exatamente como aparecem hoje.
 * - `KanbanAutomations.tagId` passa a aceitar NULO, e `pipelineId` diz de
 *   qual funil é a raia. Automação com `tagId` nulo e `pipelineId` preenchido
 *   é "da raia daquele funil". `CASCADE` no funil: raia de funil apagado não
 *   descreve mais nada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Pipelines", "defaultLaneName", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Pipelines", "defaultLaneColor", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.changeColumn("KanbanAutomations", "tagId", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn("KanbanAutomations", "pipelineId", {
      type: DataTypes.INTEGER,
      references: { model: "Pipelines", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("KanbanAutomations", "pipelineId");
    // Automação da raia não tem para onde voltar sem a coluna: sai.
    await queryInterface.sequelize.query(
      `DELETE FROM "KanbanAutomations" WHERE "tagId" IS NULL`
    );
    await queryInterface.changeColumn("KanbanAutomations", "tagId", {
      type: DataTypes.INTEGER,
      allowNull: false
    });
    await queryInterface.removeColumn("Pipelines", "defaultLaneColor");
    await queryInterface.removeColumn("Pipelines", "defaultLaneName");
  }
};
