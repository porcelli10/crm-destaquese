import { QueryInterface, DataTypes } from "sequelize";

/**
 * Nome da agenda escolhida, gravado JUNTO do `calendarId` (2026-12-04).
 *
 * A aba Agendamentos deixou de listar as 80 agendas da conta para o admin de
 * cada empresa — só a Empresa 1 (super) atribui a agenda de cada uma, numa tela
 * central. Para a empresa ver QUAL é a agenda dela sem listar as 80, o nome
 * precisa estar guardado: buscá-lo de novo seria reabrir a mesma lista que a
 * mudança existe para esconder. É a mesma razão de `calendarTimeZone` já ser
 * gravado no ato da escolha.
 *
 * Nulo nas conexões anteriores a esta data — a tela cai no e-mail da conta.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("GoogleCredentials", "calendarName", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("GoogleCredentials", "calendarName");
  }
};
