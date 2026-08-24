import { QueryInterface, DataTypes } from "sequelize";

/**
 * Quais modelos de aparelho a peça serve, como dado estruturado.
 *
 * Hoje a compatibilidade mora dentro do NOME ("FRONTAL NOTE 11 4G - NOTE 11S -
 * NOTE 12S...") e quem decide "serve num Note 12?" é o agente de IA lendo
 * texto. Medido em 2026-08-24 no catálogo da Tupã: o gpt-4.1-mini cotou a
 * frontal do Note 11/11S/12S (R$ 65) para quem pediu Note 12, existindo a
 * NOTE 12 4G (R$ 75) — porque era a mais barata. Com a lista estruturada, a
 * decisão sai do modelo de linguagem e vira comparação de string no código.
 *
 * JSONB e não TEXT: a consulta do agente compara elemento a elemento, e um
 * TEXT com separador reinventaria o problema do nome. Nulo é o normal —
 * significa "ainda não extraído", diferente de `[]` ("extraído, e não é peça
 * de modelo específico", ex.: ferramenta, cabo avulso).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Products", "compatibleModels", {
      type: DataTypes.JSONB,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Products", "compatibleModels");
  }
};
