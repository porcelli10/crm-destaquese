import { QueryInterface, DataTypes } from "sequelize";

/**
 * Template de CARROSSEL: uma mídia por card, e não uma por template.
 *
 * `cardIndex` NULO = o cabeçalho de um template comum (as linhas que já
 * existem); 0..9 = o card daquela posição num carrossel. A amostra de cada card
 * não é recuperável da Meta, e o envio exige a mídia de TODOS os cards — sem
 * guardar cada uma, o carrossel nasceria aprovado e não sairia.
 *
 * O índice único vira DOIS, parciais: o do cabeçalho continua "um por
 * template", e o dos cards passa a ser "um por posição". Um índice só sobre
 * `(…, cardIndex)` não serviria ao cabeçalho, porque em SQL `NULL` nunca é igual
 * a `NULL` e o cabeçalho poderia ser duplicado.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TemplateMedias", "cardIndex", {
      type: DataTypes.INTEGER,
      allowNull: true
    });

    await queryInterface.removeIndex(
      "TemplateMedias",
      "template_medias_conexao_nome_idioma"
    );

    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX template_medias_conexao_nome_idioma
        ON "TemplateMedias" ("whatsappId", "templateName", "language")
        WHERE "cardIndex" IS NULL
    `);
    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX template_medias_conexao_nome_idioma_card
        ON "TemplateMedias" ("whatsappId", "templateName", "language", "cardIndex")
        WHERE "cardIndex" IS NOT NULL
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DELETE FROM "TemplateMedias" WHERE "cardIndex" IS NOT NULL`
    );
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS template_medias_conexao_nome_idioma_card`
    );
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS template_medias_conexao_nome_idioma`
    );
    await queryInterface.addIndex(
      "TemplateMedias",
      ["whatsappId", "templateName", "language"],
      { unique: true, name: "template_medias_conexao_nome_idioma" }
    );
    await queryInterface.removeColumn("TemplateMedias", "cardIndex");
  }
};
