import { QueryInterface, DataTypes } from "sequelize";

/**
 * Os cards de um template de CARROSSEL numa campanha, em JSON:
 * `[{ "mediaAssetId": 12, "variaveis": { "1": { origem, campo, padrao } } }]`.
 *
 * Um por card, na ordem do template aprovado. `mediaAssetId` nulo = a mídia
 * usada na criação do template (`TemplateMedias`). As variáveis têm o mesmo
 * formato de `templateVariables` (ver `helpers/variaveisDaCampanha`) e são
 * resolvidas contato a contato.
 *
 * NULO = o template do canal não é carrossel. TEXT pelo mesmo motivo de
 * `templateVariables`: é lido inteiro e nunca consultado por dentro.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("CampaignChannels", "carouselCards", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("CampaignChannels", "carouselCards");
  }
};
