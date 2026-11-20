import { EH_COLUNA_DE_FECHAMENTO } from "./fechamentoPorOrigem";

/*
 * As vendas contadas pela DATA DA VENDA — a régua das Metas, do relatório de
 * vendedores (2026-09-24) e, desde 2026-11-20, do cartão de Vendas do Resumo.
 * Uma implementação só: duas cópias fariam o painel de metas e o relatório
 * dizerem números diferentes para o mesmo vendedor no mesmo mês.
 *
 * Venda = valor > 0 E o card na coluna de fechamento do funil dele (o do
 * ticket, ou o padrão da empresa) — a mesma condição de `vendas.ts` e da
 * conversão que vai para a Meta. Desde 2026-11-20 também é venda o card que
 * JÁ fechou e foi levado para outro funil (ver
 * `FECHOU_E_ESTA_EM_OUTRO_FUNIL_SQL`).
 *
 * ## A data é a que quem lançou o valor informou (`vendeuEm`, 2026-11-20)
 *
 * Até 2026-11-20 a data era a ENTRADA na coluna de fechamento
 * (`min(TicketTags.createdAt)`). Essa linha é RECRIADA quando o card sai e
 * volta à coluna, e a venda mudava de mês junto: na Infolan, ~93 cards
 * reorganizados na noite de 05/11/2026 viraram "venda de novembro" — o
 * Alessandro aparecia com 142 vendas (R$ 122.900) no mês e tinha 52
 * (R$ 44.183). Agora vale `Tickets.valueAt`, a "Data da venda" do lançamento
 * (a mesma que o Caixa usa); a venda nova no mesmo card, o `valueDate` dela;
 * e o card sem `valueAt` (anterior a 2026-10-09), a PRIMEIRA entrada numa
 * coluna de fechamento — pela linha do tempo ou pelo vínculo atual, a mais
 * antiga. Decisão do Fabio, com o antes e depois por vendedor medido.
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
 * (A DATA não acompanha: é a da venda — ver `vendeuEm` acima.)
 *
 * Venda que nenhuma pessoa fechou — a API externa e as automações movem card
 * sem autor — continua sem vendedor, e o relatório a mostra numa linha à
 * parte. É o que se sabe.
 *
 * Usa `:companyId`. Não use `::tipo` aqui: CAST(... AS ...) é o que não
 * esbarra no `:nome` das replacements do Sequelize.
 */
/**
 * As colunas de fechamento da empresa — a MESMA régua do relatório e da
 * conversão da Meta/Google (`EH_COLUNA_DE_FECHAMENTO`): a coluna marcada no
 * funil, toda coluna com papel 'closed' (o funil pode ter VÁRIAS: "Serviço
 * finalizado" e "Fechado") ou com nome de fechamento. Usa `:companyId`.
 *
 * Até 2026-10-12 as Metas e o relatório de vendedores contavam só a coluna
 * marcada no funil: card com valor em "Serviço finalizado" era venda no
 * relatório e não era venda na meta do vendedor.
 */
export const colunasDeFechamentoSql = `
  SELECT tg."id"
    FROM "Tags" tg
    LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
   WHERE tg."companyId" = :companyId
     AND tg."kanban" = 1
     AND COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)`;

/**
 * O card FECHOU e hoje está em OUTRO funil (2026-11-20, pedido do Fabio).
 *
 * A venda só contava enquanto o card ESTAVA na coluna de fechamento. Na
 * Destaque-se o card fechado em "Fechado" (funil Aquisição) é levado em seguida
 * para o funil de clientes ativos — e a venda sumia do Resumo, das Metas e do
 * relatório de Vendedores no instante em que ele saía. Era a razão de existir a
 * tela Fechamentos; agora as outras três contam também.
 *
 * A regra: existe na linha do tempo uma entrada do card numa coluna de
 * fechamento, e HOJE ele está no quadro, em nenhuma coluna do funil em que
 * fechou. É o "passou de fase" — pós-venda, clientes ativos, recuperação.
 *
 * O que NÃO conta, de propósito:
 * - Voltou para uma coluna anterior do MESMO funil: é venda desfeita (arrasto
 *   errado, negócio que caiu). Continua valendo o "só conta se está na coluna".
 * - Saiu do quadro (sem coluna nenhuma): não se sabe o que houve.
 * - Fechou numa coluna de um funil e segue nesse funil em outra coluna — é o
 *   caso da "Expansão fechada (WIN)" da Destaque-se, que o sync da carteira
 *   devolve para "Ativo" no dia seguinte. Esse continua só em Fechamentos, que
 *   conta a primeira entrada por funil e o valor fixado no evento.
 *
 * Medido com a consulta real, nas 130 primeiras empresas, em 20/11/2026: só a
 * Empresa 1 tinha card nessa situação (19 cards, R$ 31.665) — nenhuma outra
 * muda de número. Outubro/2026 dela: 9 vendas, R$ 18.091 = os 7 clientes de
 * Aquisição da tela Fechamentos (R$ 10.891) + 2 que seguem em "Fechado".
 *
 * `t` é o alias de "Tickets"; depende da CTE `fechamento`. O JOIN é pelo texto
 * do payload (`CAST(fc."id" AS text)`), e não o contrário: um `toTagId` que
 * não seja número derrubaria a consulta num CAST para inteiro.
 */
export const FECHOU_E_ESTA_EM_OUTRO_FUNIL_SQL = (t: string): string => `EXISTS (
         SELECT 1
           FROM "TicketEvents" ev
           JOIN fechamento fcx ON CAST(fcx."id" AS text) = ev."payload"->>'toTagId'
           JOIN "Tags" tf ON tf."id" = fcx."id"
          WHERE ev."ticketId" = ${t}."id"
            AND ev."companyId" = ${t}."companyId"
            AND ev."type" = 'column_changed'
            AND EXISTS (SELECT 1 FROM "TicketTags" tta
                          JOIN "Tags" ta ON ta."id" = tta."tagId" AND ta."kanban" = 1
                         WHERE tta."ticketId" = ${t}."id")
            AND NOT EXISTS (SELECT 1 FROM "TicketTags" tta
                              JOIN "Tags" ta ON ta."id" = tta."tagId" AND ta."kanban" = 1
                             WHERE tta."ticketId" = ${t}."id"
                               AND ta."pipelineId" IS NOT DISTINCT FROM tf."pipelineId"))`;

export const fechadasCte = `
  fechamento AS (${colunasDeFechamentoSql}),
  fechadas_base AS (
    SELECT t."id",
           coalesce(t."value", 0) AS "value",
           t."saleChannel",
           coalesce(
             t."commissionUserId",
             -- Quem orçou e teve o atendimento devolvido ao agente porque o
             -- cliente ficou sem resposta (2026-10-30, decisão do Fabio, a
             -- venda fica no nome de quem orçou). Vale enquanto ninguém aceitou
             -- o atendimento depois da devolução — aí as regras abaixo valem.
             (SELECT CAST(e."payload"->>'previousUserId' AS integer) FROM "TicketEvents" e
               WHERE e."ticketId" = t."id"
                 AND e."companyId" = t."companyId"
                 AND e."type" = 'returned'
                 AND e."payload"->>'motivo' = 'cliente_sem_resposta'
                 AND e."payload"->>'previousUserId' IS NOT NULL
                 AND NOT EXISTS (SELECT 1 FROM "TicketEvents" a
                                  WHERE a."ticketId" = t."id"
                                    AND a."type" = 'accepted'
                                    AND a."createdAt" > e."createdAt")
               ORDER BY e."createdAt" DESC
               LIMIT 1),
             (SELECT e."userId" FROM "TicketEvents" e
               WHERE e."ticketId" = t."id"
                 AND e."companyId" = t."companyId"
                 AND e."type" = 'column_changed'
                 AND e."userId" IS NOT NULL
                 AND e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)
               ORDER BY e."createdAt" DESC
               LIMIT 1),
             t."userId"
           ) AS "vendedor",
           -- A data da VENDA (2026-11-20): a que quem lançou o valor informou
           -- ("Data da venda", Tickets.valueAt) — a mesma que o Caixa usa. A
           -- entrada na coluna (TicketTags.createdAt) não serve sozinha: a
           -- linha é recriada quando o card sai e volta, e a venda mudava de
           -- mês. Card anterior a 2026-10-09 não tem valueAt: vale a PRIMEIRA
           -- entrada numa coluna de fechamento, pela linha do tempo ou pelo
           -- vínculo atual, a mais antiga.
           CASE WHEN t."valueAt" IS NOT NULL THEN t."valueAt"
                ELSE LEAST(
                  (SELECT min(e."createdAt") FROM "TicketEvents" e
                    WHERE e."ticketId" = t."id"
                      AND e."companyId" = t."companyId"
                      AND e."type" = 'column_changed'
                      AND e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)),
                  (SELECT min(tt."createdAt") FROM "TicketTags" tt
                    WHERE tt."ticketId" = t."id" AND tt."tagId" IN (SELECT fc."id" FROM fechamento fc)))
           END AS "vendeuEm",
           t."commissionAmount",
           t."commissionUserId"
      FROM "Tickets" t
     WHERE t."companyId" = :companyId
       AND coalesce(t."value", 0) > 0
       -- está na coluna de fechamento, OU já fechou e passou para outro funil
       AND (EXISTS (SELECT 1 FROM "TicketTags" tt
                     WHERE tt."ticketId" = t."id"
                       AND tt."tagId" IN (SELECT fc."id" FROM fechamento fc))
            OR ${FECHOU_E_ESTA_EM_OUTRO_FUNIL_SQL("t")})
  ),
  -- Vendas NOVAS no mesmo card (2026-11-03): o cliente voltou e a venda foi
  -- somada ao total. Cada uma conta na data e no nome de quem a lançou; a
  -- primeira venda fica com o total menos as novas.
  adicionais AS (
    SELECT h."ticketId",
           GREATEST(coalesce(h."value", 0) - coalesce(h."previousValue", 0), 0) AS "value",
           h."valueDate",
           h."userId"
      FROM "TicketValueHistories" h
     WHERE h."companyId" = :companyId
       AND h."isAdditionalSale"
       AND h."ticketId" IN (SELECT b."id" FROM fechadas_base b)
  ),
  fechadas AS (
    SELECT b."id",
           GREATEST(b."value" - coalesce(
             (SELECT sum(a."value") FROM adicionais a WHERE a."ticketId" = b."id"), 0), 0) AS "value",
           b."saleChannel", b."vendedor", b."vendeuEm"
      FROM fechadas_base b
    UNION ALL
    SELECT a."ticketId", a."value", b."saleChannel",
           coalesce(a."userId", b."vendedor"), a."valueDate"
      FROM adicionais a
      JOIN fechadas_base b ON b."id" = a."ticketId"
     WHERE a."value" > 0
  )`;

/**
 * A mesma `fechadasCte`, com a empresa já escrita no SQL — para a consulta de
 * agregados do Resumo, que é SQL cru sem `replacements` (ela usa `::json`, e
 * o Sequelize leria os dois-pontos). O id é conferido aqui porque entra cru.
 */
export const fechadasCteDaEmpresa = (companyId: number): string => {
  if (!Number.isInteger(companyId) || companyId <= 0) {
    throw new Error(`companyId inválido para a CTE de fechadas: ${companyId}`);
  }
  return fechadasCte.replace(/:companyId/g, String(companyId));
};

/** O dia civil do Brasil de uma coluna de data, como 'AAAA-MM-DD'. */
export const diaNoBrasil = (coluna: string): string =>
  `to_char(${coluna} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;
