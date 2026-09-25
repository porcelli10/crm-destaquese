import { QueryInterface, DataTypes } from "sequelize";

/**
 * A saudação própria do atendente, mandada ao aceitar o atendimento
 * (2026-09-25).
 *
 * Nulo = "não configurei", e cai no texto padrão da empresa
 * (`Settings.greetingAcceptedMessage`) — a mesma forma de
 * `Users.commissionRate` sobre `Settings.salesCommissionRate`.
 *
 * **TEXT, não VARCHAR(255).** A saudação é redigida pela loja e leva emoji,
 * quebra de linha e negrito (a medida real da DicaCell tem as três coisas); um
 * teto arbitrário viraria erro 500 na cara de quem acabou de digitar, como já
 * aconteceu com `TicketNotes.note` e `Contacts.profilePicUrl`. Quem limita o
 * tamanho é `helpers/saudacaoAoAceitar`, com um número de produto e uma frase
 * na tela.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Users", "acceptGreeting", {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: null
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Users", "acceptGreeting");
  }
};
