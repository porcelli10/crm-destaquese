import { QueryInterface, DataTypes } from "sequelize";

/**
 * Link de avaliação do Google da loja, no cadastro da empresa (2026-12-04).
 *
 * É de onde sai o link do template `avaliacao_google` (criado com a conexão
 * oficial e pelo modelo de Kanban) e do template de pedido de avaliação da
 * pesquisa. TEXT porque link do Google com `placeid` passa de 255.
 * Nulo = não configurado: o template não é criado.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Companies", "googleReviewUrl", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Companies", "googleReviewUrl");
  }
};
