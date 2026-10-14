import { QueryInterface } from "sequelize";

/*
 * `Messages.contactId` é FK com ON DELETE CASCADE e não tinha índice: para cada
 * contato apagado o Postgres varria a tabela inteira de mensagens (milhões de
 * linhas). Excluir uma empresa com 300 atendimentos passava de 100 s e a tela
 * só mostrava erro. CONCURRENTLY para não travar a escrita de mensagens, e
 * por isso fora de transação.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS "messages_contactid_idx" ON "Messages" ("contactId")`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX CONCURRENTLY IF EXISTS "messages_contactid_idx"`
    );
  }
};
