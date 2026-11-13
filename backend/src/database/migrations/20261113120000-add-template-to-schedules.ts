import { QueryInterface, DataTypes } from "sequelize";

/*
 * Agendamento por TEMPLATE (2026-11-13).
 *
 * Mensagem agendada é, quase por definição, para depois de a janela de 24h ter
 * fechado — e texto livre fora da janela a Meta recusa. Com o template escolhido
 * no agendamento, ele sai na hora marcada como template.
 *
 * - `templateName` / `templateLanguage`: nulo = agendamento de texto, como sempre.
 * - `templateVariables`: JSON `{ "1": "valor" }`, os valores das variáveis do
 *   corpo. Podem ter variáveis do contato (`{{firstName}}`), resolvidas no envio.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Schedules", "templateName", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Schedules", "templateLanguage", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Schedules", "templateVariables", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Schedules", "templateVariables");
    await queryInterface.removeColumn("Schedules", "templateLanguage");
    await queryInterface.removeColumn("Schedules", "templateName");
  }
};
