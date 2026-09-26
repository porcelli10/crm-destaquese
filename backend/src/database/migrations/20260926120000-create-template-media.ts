import { QueryInterface, DataTypes } from "sequelize";

/**
 * A mídia do cabeçalho de cada template, para o ENVIO saber o que mandar.
 *
 * ## Por que uma tabela, e não só o arquivo na Meta
 *
 * Template com cabeçalho de mídia tem DUAS mídias na vida dele: a **amostra**
 * da criação (que vira um `header_handle` e é revisada pela Meta) e a do
 * **envio**, que vai em cada disparo. A amostra não é recuperável: a Meta
 * devolve o handle e nunca o arquivo, e a listagem de templates traz só
 * `format: "IMAGE"`, sem link nenhum. Sem guardar nada do nosso lado, todo
 * envio exigiria o atendente reanexar o arquivo — e quem dispara não é só ele:
 * a campanha, a automação do Kanban, a régua de cobrança e o follow-up do
 * agente mandam template sem ninguém olhando, e ficariam quebrados para sempre
 * nesses templates.
 *
 * Então o CRM guarda o MESMO arquivo que subiu como amostra (ele já fica em
 * `public/`, que é servido) e o envio usa o link dele por padrão.
 *
 * ## Por que a chave é (conexão, nome, idioma) e não o id do template
 *
 * No canal oficial os templates não existem localmente: são listados ao vivo da
 * Graph API e identificados por nome + idioma, que é também como o envio os
 * referencia (`templateName`, `languageCode`). Guardar o id da Meta obrigaria
 * uma consulta a mais em todo envio só para achar a mídia.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TemplateMedias", {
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
      /**
       * A conexão dona do template. **CASCADE**: template pertence à WABA, e
       * apagada a conexão o registro não tem mais como ser usado.
       */
      whatsappId: {
        type: DataTypes.INTEGER,
        references: { model: "Whatsapps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      templateName: { type: DataTypes.STRING, allowNull: false },
      language: { type: DataTypes.STRING, allowNull: false, defaultValue: "pt_BR" },
      /** `IMAGE` | `VIDEO` | `DOCUMENT` — ver helpers/cabecalhoDeMidiaDoTemplate. */
      format: { type: DataTypes.STRING, allowNull: false },
      /**
       * Só o NOME do arquivo em `public/`, nunca a URL montada — é a mesma regra
       * de `Message.mediaUrl`: o host do backend muda (as duas VPS servem o
       * mesmo código) e URL gravada apontaria para a máquina errada.
       */
      fileName: { type: DataTypes.STRING, allowNull: false },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * Um template só tem UM cabeçalho. Sem esta trava, recriar o template com
     * outra imagem deixaria duas linhas e o envio escolheria pela ordem do
     * plano do Postgres — a mídia mudaria sozinha entre um disparo e outro.
     */
    await queryInterface.addIndex(
      "TemplateMedias",
      ["whatsappId", "templateName", "language"],
      { unique: true, name: "template_medias_conexao_nome_idioma" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TemplateMedias");
  }
};
