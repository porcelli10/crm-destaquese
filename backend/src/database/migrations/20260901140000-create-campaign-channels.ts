import { QueryInterface, DataTypes } from "sequelize";

/**
 * Uma campanha, vários canais — e cada canal com o próprio texto e o próprio
 * horário.
 *
 * ## Por que tabela, e não colunas em `Campaigns`
 *
 * O caminho curto seria uma lista de canais e um intervalo únicos na campanha.
 * Ele não cabe no que o canal precisa carregar:
 *
 * | canal | o que é obrigatório e ninguém mais tem |
 * |---|---|
 * | sms | 160 caracteres, e **acento derruba o segmento para 70** |
 * | email | um **assunto** |
 * | whatsapp (oficial) | o **nome do template aprovado** e o idioma |
 *
 * Um texto compartilhado entre os três significaria escrever para o pior deles
 * e mandar isso nos outros dois. Com uma linha por canal, cada um guarda o que
 * é dele — e acrescentar um canal amanhã é uma linha, não uma coluna nova em
 * `Campaigns`.
 *
 * ## `delayMinutes` conta a partir do INÍCIO da campanha, não do canal anterior
 *
 * "20 minutos depois do anterior" parece mais natural e é pior: mexer no
 * intervalo do primeiro canal empurra todos os outros, e ninguém percebe
 * olhando a tela. Contado a partir do disparo, cada linha diz uma hora que não
 * depende das vizinhas — e é esse número que vira o `delay` do job na fila.
 *
 * O primeiro canal fica em 0, que é o disparo imediato de sempre.
 *
 * ## O índice único é (campanha, canal)
 *
 * O mesmo canal duas vezes na mesma campanha mandaria a mensagem em dobro para
 * todo mundo. É a trava que a tela não pode ser a única a ter.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("CampaignChannels", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      campaignId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Campaigns", key: "id" },
        onUpdate: "CASCADE",
        /*
         * CASCADE: um canal não descreve nada sem a campanha dele. É o oposto
         * do `SET NULL` que protege a fotografia de um motivo de finalização
         * — aqui não há o que preservar depois que a campanha some.
         */
        onDelete: "CASCADE"
      },
      /** `whatsapp` | `sms` | `email` — lista fechada no código, como as
       *  plataformas de origem do lead. STRING e não ENUM: acrescentar valor a
       *  um tipo enum exige `ALTER TYPE`, e o `docker-entrypoint.sh` engole
       *  erro de migration. */
      channel: {
        type: DataTypes.STRING,
        allowNull: false
      },
      /** a ordem em que aparecem na tela; quem manda no horário é o delay */
      position: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      /** minutos depois do início da campanha. O primeiro canal é 0. */
      delayMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      /** o corpo: texto do SMS, corpo do e-mail, ou nada no template */
      message: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      /** só o e-mail tem */
      subject: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /** só o WhatsApp oficial tem */
      templateName: {
        type: DataTypes.STRING,
        allowNull: true
      },
      templateLanguage: {
        type: DataTypes.STRING,
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    await queryInterface.addIndex("CampaignChannels", ["campaignId", "channel"], {
      name: "campaign_channels_campaign_channel",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("CampaignChannels");
  }
};
