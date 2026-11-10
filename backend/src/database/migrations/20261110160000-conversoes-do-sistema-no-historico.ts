import { QueryInterface } from "sequelize";

// As conversões que o SISTEMA enviou à Meta (agendamento, venda) passam a
// aparecer no histórico de execuções do card. Aqui entram as que JÁ saíram:
// diferente das automações antigas, estas têm registro fiel em
// `MetaConversionLogs` (hora, evento, destino, erro), então a linha não é
// inventada. Só a coluna é a de HOJE do card — a da época ninguém gravou.
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      INSERT INTO "KanbanAutomationRuns"
        ("ticketId","companyId","automationId","tagId","automationName","columnName","event","status","actions","createdAt","updatedAt")
      SELECT l."ticketId", l."companyId", NULL, col."id",
             CASE l."origin" WHEN 'venda' THEN 'Conversão para a Meta — venda'
                             ELSE 'Conversão para a Meta — agendamento' END,
             col."name", 'system',
             CASE WHEN l."status" = 'enviado' THEN 'sucesso' ELSE 'falha' END,
             json_build_array(json_build_object(
               'type', 'meta_event',
               'ok', l."status" = 'enviado',
               'motivo', CASE WHEN l."status" = 'enviado'
                 THEN l."eventName" || COALESCE(' → ' || COALESCE(NULLIF(l."configName", ''), l."datasetId"), '')
                 ELSE LEFT(COALESCE(l."error", ''), 300) END
             ))::text,
             l."createdAt", l."createdAt"
        FROM "MetaConversionLogs" l
        JOIN "Tickets" t ON t."id" = l."ticketId"
        LEFT JOIN LATERAL (
          SELECT tg."id", tg."name"
            FROM "TicketTags" tt
            JOIN "Tags" tg ON tg."id" = tt."tagId"
           WHERE tt."ticketId" = l."ticketId"
             AND tg."companyId" = l."companyId"
             AND tg."kanban" = 1
           ORDER BY tt."updatedAt" DESC
           LIMIT 1
        ) col ON true
       WHERE l."origin" IN ('venda', 'agendamento')
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DELETE FROM "KanbanAutomationRuns" WHERE "event" = 'system' AND "automationId" IS NULL`
    );
  }
};
