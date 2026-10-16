import { QueryInterface } from "sequelize";

/*
 * Índices por `ticketId` que faltavam (16/10/2026, queixa de lentidão do Igor).
 *
 * Medido em produção antes: `TicketTraking` sem índice nenhum além da PK, e o
 * `FindOrCreateATicketTrakingService` roda a cada mensagem — 33 milhões de seq
 * scans, ~10 ms cada. `TicketCustomFields` idem (~9 ms). Em `Messages` só havia
 * (companyId, ticketId): consulta só por `ticketId` percorria o índice inteiro
 * (72 ms). Depois: 0,15 ms / 0,5 ms / 7 ms.
 *
 * Em produção já foram criados à mão com CONCURRENTLY no mesmo dia; o
 * `IF NOT EXISTS` faz esta migration não fazer nada lá.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const q = queryInterface.sequelize;
    await q.query(
      `CREATE INDEX IF NOT EXISTS ticket_traking_ticket_id_aberto ON "TicketTraking" ("ticketId") WHERE "finishedAt" IS NULL`
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS ticket_traking_ticket_id ON "TicketTraking" ("ticketId")`
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS ticket_custom_fields_ticket_id ON "TicketCustomFields" ("ticketId")`
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS messages_ticket_id_created_at ON "Messages" ("ticketId", "createdAt")`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    const q = queryInterface.sequelize;
    await q.query(`DROP INDEX IF EXISTS ticket_traking_ticket_id_aberto`);
    await q.query(`DROP INDEX IF EXISTS ticket_traking_ticket_id`);
    await q.query(`DROP INDEX IF EXISTS ticket_custom_fields_ticket_id`);
    await q.query(`DROP INDEX IF EXISTS messages_ticket_id_created_at`);
  }
};
