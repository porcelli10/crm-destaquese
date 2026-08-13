import { QueryInterface, DataTypes } from "sequelize";

/**
 * Link público de acompanhamento da O.S.
 *
 * O cliente abre `/os/<token>` e vê o andamento, o orçamento e o prazo — sem
 * login, sem cadastro. É o que corta a ligação "e aí, ficou pronto?", e o link
 * viaja na mensagem automática do WhatsApp que a O.S. já dispara.
 *
 * ## Por que um token, e não o id
 *
 * `/os/57` seria adivinhável: qualquer pessoa trocaria o número e leria a
 * ordem de serviço de outro cliente — nome, telefone, aparelho e valor. O
 * token é `gen_random_uuid()` sem hífens: 32 hexadecimais, 128 bits. Não há
 * como enumerar.
 *
 * `gen_random_uuid()` é nativo do Postgres desde a versão 13 (aqui roda 14),
 * então não precisa da extensão `pgcrypto`.
 *
 * ## O backfill não pode usar um valor só
 *
 * As O.S. que já existem recebem token na mesma migration. Um `DEFAULT` fixo
 * daria o MESMO token para todas — e aí um link abriria a ordem de qualquer
 * um. O `UPDATE` chama a função por linha, e o índice único garante o resto.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "publicToken", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.sequelize.query(
      `UPDATE "ServiceOrders"
          SET "publicToken" = replace(gen_random_uuid()::text, '-', '')
        WHERE "publicToken" IS NULL`
    );

    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX service_orders_public_token_idx
         ON "ServiceOrders" ("publicToken")
         WHERE "publicToken" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "publicToken");
  }
};
