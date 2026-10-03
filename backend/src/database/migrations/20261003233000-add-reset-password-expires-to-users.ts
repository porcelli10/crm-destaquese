import { QueryInterface, DataTypes } from "sequelize";

/**
 * Validade do código de redefinição de senha (2026-10-03).
 *
 * O código mandado por e-mail ficava em `Users.resetPassword` e valia PARA
 * SEMPRE: um e-mail antigo esquecida na caixa de entrada (ou vazado) trocava a
 * senha meses depois. Agora ele nasce com hora para vencer, e a troca só
 * acontece dentro dela. Código anterior a esta migration fica sem validade
 * (nulo) e deixa de valer — basta pedir outro.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Users", "resetPasswordExpiresAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Users", "resetPasswordExpiresAt");
  }
};
