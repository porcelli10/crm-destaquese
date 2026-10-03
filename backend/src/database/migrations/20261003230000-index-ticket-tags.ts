import { QueryInterface } from "sequelize";

/**
 * Índices em `TicketTags` (2026-10-03).
 *
 * A tabela nasceu sem índice nenhum — nem chave primária. Toda leitura por
 * atendimento ("quais são as etiquetas deste ticket", feita a cada conversa
 * aberta e, desde hoje, a cada mensagem gravada) e por etiqueta ("quantos
 * cards tem esta coluna") lia as ~39 mil linhas inteiras. Hoje custa ~1 ms;
 * o custo cresce junto com a tabela.
 *
 * `IF NOT EXISTS` porque a migration pode ser reexecutada num banco em que o
 * índice já foi criado à mão.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'CREATE INDEX IF NOT EXISTS "ticket_tags_ticket_id" ON "TicketTags" ("ticketId")'
    );
    await queryInterface.sequelize.query(
      'CREATE INDEX IF NOT EXISTS "ticket_tags_tag_id" ON "TicketTags" ("tagId")'
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'DROP INDEX IF EXISTS "ticket_tags_ticket_id"'
    );
    await queryInterface.sequelize.query(
      'DROP INDEX IF EXISTS "ticket_tags_tag_id"'
    );
  }
};
