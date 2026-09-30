import { QueryInterface, DataTypes } from "sequelize";

/**
 * Por onde o atendimento foi assumido (2026-09-30).
 *
 * `phone` = alguém respondeu pelo WhatsApp do aparelho. O eco do celular não
 * diz QUEM foi (das 41 mil respostas medidas, zero com `userId`), então o card
 * do Kanban mostra "Assumido no WA" no lugar da foto do atendente. Qualquer
 * outro valor = assumido dentro do CRM. Nulo = ninguém assumiu (ou o
 * atendimento voltou para a fila).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "acceptedVia", {
      type: DataTypes.STRING,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tickets", "acceptedVia");
  }
};
