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
 *
 * ## O vendedor é QUEM FECHOU, e isso foi corrigido em 2026-09-25
 *
 * A régua era `coalesce(commissionUserId, userId)` — o beneficiário congelado
 * da comissão e, sem ele, o dono do atendimento. Ela creditava a venda a
 * NINGUÉM em praticamente toda a base, e o sintoma era exatamente "o vendedor
 * fechou e o valor não subiu no relatório dele":
 *
 * - **`Tickets.userId` é nulo em quem trabalha pelo Kanban.** Ele só é
 *   preenchido por quem ACEITA o atendimento no painel; arrastar o card não
 *   atribui dono. Medido na produção em 2026-09-25: das 13 vendas da Empresa 1,
 *   **13 sem dono**; na base inteira, 54 cards com valor e 33 sem dono.
 * - **`commissionUserId` nunca está preenchido**, e não é descuido: ele só é
 *   congelado quando existe % de comissão, e **nenhuma empresa tem** (zero em
 *   `Settings.salesCommissionRate`, zero em `Users.commissionRate`). Um
 *   relatório de VENDAS não pode depender de alguém ter configurado comissão.
 *
 * Quem fechou a venda é quem moveu o card para a coluna de fechamento, e esse
 * dado já existia: o evento `column_changed` da linha do tempo guarda o autor
 * e o destino. É o mesmo evento que alimenta a coluna "moveu p/ fechado" do
 * relatório — ele sabia quem fechou e não usava isso para creditar a venda.
 *
 * A precedência é: comissão congelada (é a fotografia deliberada de quem
 * recebe) → quem fechou → o dono do atendimento. As duas primeiras coincidem
 * por construção, porque o congelamento passou a usar a mesma pergunta.
 *
 * **O mais RECENTE, e não o primeiro.** Card que sai e volta à coluna de
 * fechamento foi fechado de novo — e a venda é de quem a fechou desta vez.
 * (A DATA continua sendo a primeira entrada: ver o `min()` acima.)
 *
 * Venda que nenhuma pessoa fechou — a API externa e as automações movem card
 * sem autor — continua sem vendedor, e o relatório a mostra numa linha à
 * parte. É o que se sabe.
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
           coalesce(
             t."commissionUserId",
             (SELECT e."userId" FROM "TicketEvents" e
               WHERE e."ticketId" = t."id"
                 AND e."companyId" = t."companyId"
                 AND e."type" = 'column_changed'
                 AND e."userId" IS NOT NULL
                 AND e."payload"->>'toTagId' = CAST(p."closedTagId" AS text)
               ORDER BY e."createdAt" DESC
               LIMIT 1),
             t."userId"
           ) AS "vendedor",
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
