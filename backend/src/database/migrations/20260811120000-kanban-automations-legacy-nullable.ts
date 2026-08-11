import { QueryInterface, DataTypes } from "sequelize";

/**
 * As colunas legadas `trigger` e `action` de `KanbanAutomations` nasceram
 * `NOT NULL` na migration de criação (`20260709120000`). A migration
 * `20260709150000` acrescentou o schema novo (`triggers`/`actions` no plural,
 * mais `name`/`description`/`settings`), mas **esqueceu de afrouxar o NOT NULL
 * das colunas legadas**.
 *
 * O `AutomationBuilderModal` (o painel de automações da coluna do Kanban) só
 * manda o schema novo, e o controller grava `trigger`/`action` como `null`.
 * Inserir `null` numa coluna `NOT NULL` derruba o `KanbanAutomation.create`
 * com `null value in column "trigger" ... violates not-null constraint` — um
 * erro Sequelize não tratado que o `app.ts` devolve como
 * `500 ERR_INTERNAL_SERVER_ERROR`, e a tela mostra "erro inesperado".
 *
 * Isso quebrava TODA automação criada pelo modal novo (mensagem, template,
 * mover coluna, tag...), não só as de template. Verificado no log de produção
 * em 2026-08-11.
 *
 * As colunas legadas passam a ser opcionais — é a intenção do design: elas só
 * existem para compatibilidade com as automações simples antigas.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.changeColumn("KanbanAutomations", "trigger", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.changeColumn("KanbanAutomations", "action", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.changeColumn("KanbanAutomations", "trigger", {
      type: DataTypes.STRING,
      allowNull: false
    });
    await queryInterface.changeColumn("KanbanAutomations", "action", {
      type: DataTypes.STRING,
      allowNull: false
    });
  }
};
