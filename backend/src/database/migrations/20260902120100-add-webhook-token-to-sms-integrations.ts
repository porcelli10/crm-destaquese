import { QueryInterface, DataTypes } from "sequelize";

/**
 * O endereço que o cliente cola no painel do provedor para o status voltar.
 *
 * ## Por que um token, e não só a referência da mensagem
 *
 * O caminho óbvio seria receber o webhook num endereço único e achar a empresa
 * pela `reference` que vem dentro dele. Três coisas quebram isso:
 *
 * 1. O webhook de **homologação** (tipo 5000) não traz referência nenhuma —
 *    só uma frase. Não há por onde saber de quem é.
 * 2. O de **resposta** (3000) chama o mesmo campo de `sms_msg_id`, não de
 *    `reference`.
 * 3. Um endereço público que aceita "mude o status desta mensagem" sem provar
 *    nada é um alvo. Com o token o alcance de quem não o tem é ZERO, e não
 *    "só as mensagens cuja referência ele adivinhar".
 *
 * 128 bits, não enumerável — o mesmo formato do token da O.S. pública e do da
 * roleta. Ele identifica a EMPRESA, e é a única coisa que o endereço prova.
 *
 * ## Ele não substitui a chave de API, e não faz o mesmo trabalho
 *
 * `apiKey` é o que o CRM usa para FALAR com o provedor; este é o que o
 * provedor usa para falar com o CRM. Trocar a chave (por vazamento, por
 * exemplo) não pode obrigar o cliente a reconfigurar o webhook no painel
 * dele, e é por isso que são dois valores.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("SmsIntegrations", "webhookToken", {
      type: DataTypes.STRING,
      allowNull: true
    });

    /*
     * Backfill com um token POR LINHA.
     *
     * Um `defaultValue` fixo daria o MESMO token para todas as integrações
     * existentes, e um endereço receberia o status de qualquer empresa — o
     * erro que a migration do token da O.S. pública já teve de evitar da
     * mesma forma.
     *
     * `gen_random_uuid()` é nativa no PostgreSQL 14 (o da VPS); sem os hífens
     * são os mesmos 32 hexadecimais dos outros tokens do sistema.
     */
    await queryInterface.sequelize.query(
      `UPDATE "SmsIntegrations"
          SET "webhookToken" = replace(gen_random_uuid()::text, '-', '')
        WHERE "webhookToken" IS NULL`
    );

    await queryInterface.addIndex("SmsIntegrations", ["webhookToken"], {
      name: "sms_integrations_webhook_token",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex(
      "SmsIntegrations",
      "sms_integrations_webhook_token"
    );
    await queryInterface.removeColumn("SmsIntegrations", "webhookToken");
  }
};
