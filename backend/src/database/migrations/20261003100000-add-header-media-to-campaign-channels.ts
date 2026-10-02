import { QueryInterface, DataTypes } from "sequelize";

/**
 * A mídia do cabeçalho do template de uma campanha de WhatsApp.
 *
 * ## Por que existe
 *
 * Campanha de WhatsApp só sai por TEMPLATE aprovado (a janela de 24h está
 * fechada para quem recebe marketing), e o disparo oficial nunca enviou mídia
 * nenhuma: o anexo e a "Lista de arquivos" da campanha só valiam para o
 * Baileys, que ninguém usa. Para uma campanha levar imagem, vídeo ou PDF a
 * mídia precisa ir no CABEÇALHO de um template aprovado com cabeçalho de mídia.
 *
 * ## `headerMediaId` aponta para a biblioteca de mídia
 *
 * `MediaAssets` é o cadastro de arquivos da empresa (o mesmo dos Funis de
 * mensagem). `SET NULL` ao apagar: o canal continua existindo — e o disparo
 * diz "mídia do cabeçalho não encontrada" em vez de a campanha desaparecer.
 *
 * ## O id da mídia NA META é cache
 *
 * Mandar o mesmo arquivo para milhares de contatos subindo-o a cada um custaria
 * milhares de uploads. A Meta devolve um id válido por 30 dias, e o disparo o
 * reaproveita (`headerMetaMediaId` + `headerMetaMediaAt`). É cache, não dado:
 * se o arquivo for trocado, regrava-se.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("CampaignChannels", "headerMediaId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "MediaAssets", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });

    await queryInterface.addColumn("CampaignChannels", "headerMetaMediaId", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.addColumn("CampaignChannels", "headerMetaMediaAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("CampaignChannels", "headerMetaMediaAt");
    await queryInterface.removeColumn("CampaignChannels", "headerMetaMediaId");
    await queryInterface.removeColumn("CampaignChannels", "headerMediaId");
  }
};
