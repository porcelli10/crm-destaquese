import { QueryInterface, DataTypes } from "sequelize";

/**
 * A biblioteca de mídia da empresa: sobe a imagem ou o áudio UMA vez, dá um
 * nome, e usa em quantos passos de funil quiser.
 *
 * ## Por que uma tabela nova, com cinco cadastros de mídia já no repositório
 *
 * Os que existem não servem, e cada um por um motivo:
 *
 * | onde | por que não |
 * |---|---|
 * | `QuickMessages.mediaPath` | um arquivo por resposta rápida, preso a ela |
 * | `Campaigns.mediaPath` | um arquivo por campanha, preso a ela |
 * | `Files` / `FilesOptions` | é "lista com N arquivos" para mandar de uma vez, não "um arquivo por passo" — e está vazia desde que nasceu |
 * | `FlowImgs` / `FlowAudios` | biblioteca por empresa, mas partida em duas tabelas por TIPO e com só um `name`: sem mimetype, sem tamanho, sem nome de exibição |
 *
 * O que faltava era um cadastro **por empresa**, com nome de exibição, que
 * qualquer coisa possa referenciar por FK. É isto.
 *
 * ## O arquivo mora na RAIZ de `public/`
 *
 * Mesma regra do PDF da O.S. e do `Messages.mediaUrl`: os senders gravam e
 * servem por `${BACKEND_URL}/public/<arquivo>`, e subpasta quebra o download
 * dentro do CRM sem erro visível. A coluna guarda **só o nome do arquivo** —
 * quem monta a URL é o getter do model, senão a linha ficaria amarrada ao host
 * e a mídia de todo mundo quebraria junto no dia em que o domínio mudasse.
 *
 * ## O nome do arquivo é o HASH do conteúdo
 *
 * `helpers/prepararMidiaParaEnvio.deduplicarUpload` renomeia o upload para
 * `<sha256>.<ext>`, então dois cadastros do mesmo arquivo apontam para o mesmo
 * inode e o disco não paga duas vezes. Por isso **não** há índice único em
 * `fileName`: a mesma arte pode legitimamente ser cadastrada com dois nomes
 * (“Tabela de preços” e “Tabela — atacado”), e apagar um não pode levar o
 * arquivo do outro.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MediaAssets", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /** Como a pessoa reconhece o arquivo na hora de escolher. */
      name: { type: DataTypes.STRING, allowNull: false },
      /** Só o nome do arquivo em `public/`. Ver acima. */
      fileName: { type: DataTypes.STRING, allowNull: false },
      /**
       * `image` | `audio` | `video` | `document`, derivado do mimetype.
       *
       * Guardado, e não recalculado na leitura: é por ele que a tela filtra o
       * seletor, e derivar em cada consulta espalharia a mesma regra por todo
       * lugar que lista mídia.
       */
      mediaType: { type: DataTypes.STRING, allowNull: false },
      mimetype: { type: DataTypes.STRING, allowNull: false },
      /** Em bytes. A tela mostra, e é o que denuncia um vídeo grande demais. */
      size: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * Nome único por empresa: o seletor mostra o nome, e dois "Tabela de
     * preços" na mesma lista tornam impossível saber qual foi escolhido.
     */
    await queryInterface.addIndex("MediaAssets", ["companyId", "name"], {
      unique: true,
      name: "media_assets_company_name"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MediaAssets");
  }
};
