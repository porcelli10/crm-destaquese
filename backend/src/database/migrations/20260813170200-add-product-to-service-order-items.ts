import { QueryInterface, DataTypes } from "sequelize";

/**
 * Liga o item do orçamento ao catálogo.
 *
 * `productId` é OPCIONAL, e isso não é frouxidão:
 *
 * - Os itens que já existem no banco são texto livre e não têm como ser
 *   associados a produto nenhum depois do fato. Exigir o vínculo faria a
 *   migration inventar dados.
 * - Uma oficina orça coisa que não está no catálogo o tempo todo ("cola",
 *   "parafuso avulso", "taxa de urgência"). Obrigar cadastro para orçar
 *   travaria o atendimento no balcão.
 *
 * `description` continua sendo o que sai no PDF. Quando há `productId`, a
 * descrição nasce do nome do produto, mas segue editável: o cliente lê "Tela
 * iPhone 11 (original)", não o código interno da loja.
 *
 * A consequência prática: a baixa automática de estoque só acontece nos itens
 * que TÊM `productId`. Item de texto livre é ignorado — e é isso que faz o
 * recurso poder nascer ligado sem quebrar nada de quem ainda não cadastrou
 * produto.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrderItems", "productId", {
      type: DataTypes.INTEGER,
      references: { model: "Products", key: "id" },
      onUpdate: "CASCADE",
      // Produto apagado não pode levar o item do orçamento junto: o histórico
      // da O.S. tem de continuar legível.
      onDelete: "SET NULL",
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrderItems", "productId");
  }
};
