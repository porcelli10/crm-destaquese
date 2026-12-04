import { QueryInterface, DataTypes } from "sequelize";

/**
 * Troca obrigatória da senha no primeiro acesso (2026-12-04, Fabio).
 *
 * A empresa nasce com uma senha padrão que o Fabio passa ao cliente; o admin
 * criado junto com a empresa fica marcado e, no primeiro login, o painel abre
 * um popup que não fecha até ele trocar a senha.
 *
 * Nasce `false` para todos os usuários que já existem: ninguém em operação é
 * obrigado a trocar por causa de um deploy.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Users", "mustChangePassword", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Users", "mustChangePassword");
  }
};
