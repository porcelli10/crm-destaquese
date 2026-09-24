import { QueryInterface, DataTypes } from "sequelize";

/**
 * A quinta origem do estoque: a SmartPOS, que o CRM PUXA por API.
 *
 * A credencial tem DUAS metades (`X-Api-Key-Id` e `X-Api-Key-Secret`), e
 * nenhuma das colunas que existem serve sem mentir o nome: `token` é o Bearer
 * do Minha Loja Conectada, em texto puro; `nexEmail`/`nexPassword` são login
 * de pessoa. Mesma razão da migration do Nex: colunas com nome próprio dizem o
 * que são.
 *
 * `apiKeySecret` guarda o valor já CIFRADO por `segredoDeIntegracao` — a doc
 * da SmartPOS avisa que a chave dá acesso total aos dados da loja lá.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "StockIntegrations",
        "apiKeyId",
        { type: DataTypes.STRING, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "StockIntegrations",
        "apiKeySecret",
        { type: DataTypes.TEXT, allowNull: true },
        { transaction }
      );
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeColumn("StockIntegrations", "apiKeySecret", {
        transaction
      });
      await queryInterface.removeColumn("StockIntegrations", "apiKeyId", {
        transaction
      });
    });
  }
};
