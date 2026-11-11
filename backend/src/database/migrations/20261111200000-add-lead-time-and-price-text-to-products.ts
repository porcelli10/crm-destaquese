import { QueryInterface, DataTypes } from "sequelize";

/*
 * Duas colunas que uma TABELA DE PREÇOS de serviço traz e um catálogo de peças
 * não traz (2026-11-11, VIRABC):
 *
 * - `leadTime`: prazo estimado do serviço ("1 hora", "15 dias"), para o agente
 *   dizer junto do preço.
 * - `priceText`: o que a origem escreveu no lugar do preço ("CONSULTAR",
 *   "NÃO TEM"). Sem ele o produto sairia com preço 0, e o agente leria isso
 *   como "preço desconhecido" sem saber que a loja disse "consultar".
 *
 * Nulo nas duas = a origem não informou, que é o caso de todo produto de hoje.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Products", "leadTime", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Products", "priceText", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Products", "priceText");
    await queryInterface.removeColumn("Products", "leadTime");
  }
};
