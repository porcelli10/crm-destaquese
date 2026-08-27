import { QueryInterface, DataTypes } from "sequelize";

/**
 * Sincronização passa a poder sobrescrever o NOME do produto com o da origem.
 *
 * Desligado por padrão, de propósito: a regra geral continua sendo "quem
 * renomeou uma peça aqui fez isso para achá-la". A flag existe para a loja em
 * que ninguém cura nome no CRM e a origem é a única verdade — caso real da
 * Tigre (27/08): a origem renomeou a frontal acrescentando "C75X" e o espelho
 * ficou com o nome velho, então a busca do agente de IA respondia "sem
 * estoque" para uma peça com 3 na prateleira (e havia produto de nome "nada").
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("StockIntegrations", "updateNames", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("StockIntegrations", "updateNames");
  }
};
