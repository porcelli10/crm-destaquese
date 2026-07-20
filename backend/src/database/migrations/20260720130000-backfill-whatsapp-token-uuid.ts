import { QueryInterface } from "sequelize";

// Backfill: conexões com token vazio/nulo passam a ter um UUID. O token é a
// credencial da API externa (Authorization: Bearer); token vazio casaria com
// qualquer conexão no tokenAuth. gen_random_uuid() é nativo no PostgreSQL 14.
// Sem rollback: não faz sentido reverter para strings vazias.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `UPDATE "Whatsapps" SET "token" = gen_random_uuid()::text
       WHERE "token" IS NULL OR "token" = ''`
    );
  },

  down: async () => {
    // sem reversão
  }
};
