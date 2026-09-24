/*
 * As vendas contadas pela data em que FECHARAM — a régua das Metas e do
 * relatório de vendedores (2026-09-24). Uma implementação só: duas cópias
 * fariam o painel de metas e o relatório dizerem números diferentes para o
 * mesmo vendedor no mesmo mês.
 *
 * Venda = valor > 0 E o card na coluna de fechamento do funil dele (o do
 * ticket, ou o padrão da empresa) — a mesma condição de `vendas.ts` e da
 * conversão que vai para a Meta. A data é a ENTRADA na coluna de fechamento
 * (`TicketTags.createdAt`, `min()` porque a tabela não tem índice único).
 * O vendedor é o beneficiário congelado da comissão e, sem ele, o dono do
 * atendimento.
 *
 * Usa `:companyId`. Não use `::tipo` aqui: CAST(... AS ...) é o que não
 * esbarra no `:nome` das replacements do Sequelize.
 */
export const fechadasCte = `
  padrao AS (
    SELECT pp."id" FROM "Pipelines" pp
     WHERE pp."companyId" = :companyId
     ORDER BY pp."position" ASC, pp."id" ASC
     LIMIT 1
  ),
  fechadas AS (
    SELECT t."id",
           coalesce(t."value", 0) AS "value",
           t."saleChannel",
           coalesce(t."commissionUserId", t."userId") AS "vendedor",
           (SELECT min(tt."createdAt") FROM "TicketTags" tt
             WHERE tt."ticketId" = t."id" AND tt."tagId" = p."closedTagId") AS "fechouEm"
      FROM "Tickets" t
      JOIN "Pipelines" p
        ON p."id" = coalesce(t."pipelineId", (SELECT "id" FROM padrao))
     WHERE t."companyId" = :companyId
       AND coalesce(t."value", 0) > 0
       AND p."closedTagId" IS NOT NULL
  )`;

/** O dia civil do Brasil de uma coluna de data, como 'AAAA-MM-DD'. */
export const diaNoBrasil = (coluna: string): string =>
  `to_char(${coluna} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;
