import {
  COLUNAS_DE_FECHAMENTO_SQL,
  EH_COLUNA_DE_FECHAMENTO,
  RESULTADO_SQL
} from "./fechamentoPorOrigem";
import { taxaDeAgendamento, EH_EVENTO_DE_AGENDAMENTO, EH_EVENTO_DE_FALTA, EH_EVENTO_DE_VAI_SEM_AGENDAR } from "./agendamento";

/**
 * O funil de COORTE do período (Fábio, 09/10/2026): dos atendimentos que
 * CHEGARAM no período, quantos agendaram, quantos fecharam, e quantos dos
 * agendados fecharam — não importa QUANDO agendaram ou fecharam.
 *
 * Substitui a "Taxa de fechamento" antiga no cartão. Aquela olhava quem teve
 * DESFECHO no período (qualquer data de chegada) e dividia ganhos por
 * ganhos + perdas: media a produtividade de baixa da equipe, e subia quando
 * ela só finalizava os bons e deixava os ruins em aberto. Na INFOLAN
 * (01–08/10) dizia 25,2% onde o funil diz 9,2%. Pra decidir mídia e julgar
 * atendimento, é o funil que responde.
 *
 * "Fechou" = card na coluna de fechamento do funil ("Serviço finalizado",
 * "Fechado"...) OU motivo de finalização Ganho. Motivo Perda explícito nunca
 * conta como fechado, mesmo com o card na coluna. Valor do ticket NÃO entra.
 *
 * Lê a CTE `agend` (a mesma régua do cartão de agendamento) e a `env` (canal
 * de resposta): as duas precisam vir ANTES desta na consulta. `soIa` = só a
 * FixIA respondeu (nenhuma mensagem de pessoa, celular ou CRM) — a mesma
 * régua do cartão "Só a FixIA respondeu", para a dica dizer até onde ela foi.
 */
export const funilCte = (
  base = "filtered",
  companyId = 0,
  dateFrom?: string,
  dateTo?: string
): string => {
  // "Fechou DENTRO do período": entrou na coluna de fechamento ou finalizou com
  // Ganho na janela. É a produção da semana, separada do "fechou em qualquer
  // data" da coorte. Sem período → false.
  const jt: string[] = [];
  const je: string[] = [];
  if (dateFrom) { jt.push(`tt."createdAt" >= '${dateFrom} 00:00:00-03:00'`); je.push(`te."createdAt" >= '${dateFrom} 00:00:00-03:00'`); }
  if (dateTo)   { jt.push(`tt."createdAt" <= '${dateTo} 23:59:59.999-03:00'`); je.push(`te."createdAt" <= '${dateTo} 23:59:59.999-03:00'`); }
  const fechouNoPeriodo = !jt.length ? "false" : `(
               EXISTS (SELECT 1 FROM "TicketTags" tt
                         JOIN "Tags" tg ON tg."id" = tt."tagId"
                         JOIN "Pipelines" pt ON pt."id" = tg."pipelineId"
                        WHERE tt."ticketId" = f."id" AND tg."companyId" = ${Number(companyId)} AND tg."kanban" = 1
                          AND ${EH_COLUNA_DE_FECHAMENTO("tg", "pt")}
                          AND ${jt.join(" AND ")})
               OR (cr."outcome" = 'ganho' AND EXISTS (SELECT 1 FROM "TicketEvents" te
                        WHERE te."ticketId" = f."id" AND te."companyId" = ${Number(companyId)} AND te."type" = 'closed'
                          AND ${je.join(" AND ")}))
             )`;
  return `
    funil AS (
      SELECT f."id",
             coalesce(ag."agendou", false) AS agendou,
             CASE WHEN fl."ticketId" IS NOT NULL AND ${RESULTADO_SQL("f", "cr")} IS DISTINCT FROM 'ganho' THEN 'perda'
                  ELSE ${RESULTADO_SQL("f", "cr")} END AS motivo,
             (fc."ticketId" IS NOT NULL) AS "naColuna",
             ${fechouNoPeriodo} AS "fechouNoPeriodo",
             -- NO-SHOW (09/10/2026): passou pela coluna "Não compareceu" em
             -- algum momento. Lê o EVENTO (column_changed), não a etiqueta: a
             -- etiqueta sai quando o card avança, e o que se quer saber é se o
             -- cliente faltou — mesmo que depois tenha remarcado ou fechado.
             -- Só conta como no-show quem AGENDOU: na IBTECH a coluna recebe
             -- quem sumiu sem nunca marcar (49 de 53), e isso não é falta.
             (ns."ticketId" IS NOT NULL AND coalesce(ag."agendou", false)) AS "noShow",
             -- Remarcou: entrou em "Agendado" DEPOIS da falta.
             (ns."ticketId" IS NOT NULL AND coalesce(ag."agendou", false) AND EXISTS (
                SELECT 1 FROM "TicketEvents" re
                 WHERE re."ticketId" = f."id" AND re."companyId" = ${Number(companyId)}
                   AND re."type" = 'column_changed'
                   AND (${EH_EVENTO_DE_AGENDAMENTO("re")})
                   AND re."createdAt" > ns."primeira")) AS "reagendou",
             (fl."ticketId" IS NOT NULL) AS "naColunaPerdida",
             -- VAI SEM AGENDAR (13/10/2026): passou pela coluna em algum momento
             -- (o agente move pra lá quem disse que vai à loja sem marcar).
             EXISTS (
                SELECT 1 FROM "TicketEvents" vs
                 WHERE vs."ticketId" = f."id" AND vs."companyId" = ${Number(companyId)}
                   AND vs."type" = 'column_changed'
                   AND (${EH_EVENTO_DE_VAI_SEM_AGENDAR("vs")})) AS "vaiSemAgendar",
             -- VAI SEM AGENDAR PELA EQUIPE (28/11/2026, Fábio): uma PESSOA moveu o card para a
             -- coluna e o agente nunca moveu (nenhuma entrada via API). O /resultados do agente soma
             -- isto ao 🚶 que a IA registra na conversa: sem a condição da API o mesmo lead contaria
             -- duas vezes (a IA registra E move o card). Automação (sem usuário) fica de fora.
             (EXISTS (
                SELECT 1 FROM "TicketEvents" vh
                 WHERE vh."ticketId" = f."id" AND vh."companyId" = ${Number(companyId)}
                   AND vh."type" = 'column_changed' AND vh."userId" IS NOT NULL
                   AND vh."payload"->>'via' IS DISTINCT FROM 'api'
                   AND (${EH_EVENTO_DE_VAI_SEM_AGENDAR("vh")}))
              AND NOT EXISTS (
                SELECT 1 FROM "TicketEvents" va
                 WHERE va."ticketId" = f."id" AND va."companyId" = ${Number(companyId)}
                   AND va."type" = 'column_changed' AND va."payload"->>'via' = 'api'
                   AND (${EH_EVENTO_DE_VAI_SEM_AGENDAR("va")}))) AS "vaiSemAgendarEquipe",
             -- INTENÇÃO DE COMPRA (13/10/2026): o agente marca a etiqueta "Venda"
             -- (tool registrar_venda) em quem quer COMPRAR (acessório/aparelho),
             -- por oposição a consertar. A etiqueta é do ticket (TicketTags).
             EXISTS (
                SELECT 1 FROM "TicketTags" bt
                  JOIN "Tags" btg ON btg."id" = bt."tagId"
                 WHERE bt."ticketId" = f."id" AND btg."companyId" = ${Number(companyId)}
                   AND lower(btg."name") = 'venda') AS "intencaoCompra",
             -- LEAD QUALIFICADO (14/11/2026, Fábio): o agente classifica de madrugada todo
             -- lead novo e põe a etiqueta comum "QUALIFICADO" em quem quer serviço ou produto
             -- (fornecedor, amigo, pós-venda ficam sem). Nome EXATO em maiúsculas e kanban = 0
             -- de propósito: há empresas com COLUNA "Qualificado" no Kanban, que não é isto.
             EXISTS (
                SELECT 1 FROM "TicketTags" qt
                  JOIN "Tags" qtg ON qtg."id" = qt."tagId"
                 WHERE qt."ticketId" = f."id" AND qtg."companyId" = ${Number(companyId)}
                   AND qtg."kanban" = 0 AND qtg."name" = 'QUALIFICADO') AS "qualificado",
             (coalesce(e.celular, 0) = 0 AND coalesce(e.crm, 0) = 0 AND coalesce(e.ia, 0) > 0) AS "soIa"
        FROM ${base} f
        LEFT JOIN "TicketCloseReasons" cr ON cr."id" = f."closeReasonId"
        LEFT JOIN agend ag ON ag."ticketId" = f."id"
        LEFT JOIN env   e  ON e."ticketId"  = f."id"
        LEFT JOIN (
          SELECT te."ticketId", min(te."createdAt") AS "primeira"
            FROM "TicketEvents" te
           WHERE te."companyId" = ${Number(companyId)}
             AND te."type" = 'column_changed'
             AND (${EH_EVENTO_DE_FALTA("te")})
           GROUP BY 1
        ) ns ON ns."ticketId" = f."id"
        -- Card numa coluna de papel 'lost' ("9 - PERDIDO/ RECUSADO"): perda
        -- mesmo sem motivo de finalização.
        LEFT JOIN LATERAL (
          SELECT tt."ticketId" FROM "TicketTags" tt
            JOIN "Tags" tgl ON tgl."id" = tt."tagId"
           WHERE tt."ticketId" = f."id" AND tgl."companyId" = ${Number(companyId)} AND tgl."papel" = 'lost'
           LIMIT 1
        ) fl ON TRUE
        LEFT JOIN "Pipelines" p
          ON p."id" = coalesce(
               f."pipelineId",
               (SELECT pp."id" FROM "Pipelines" pp
                 WHERE pp."companyId" = ${Number(companyId)}
                 ORDER BY pp."position" ASC, pp."id" ASC
                 LIMIT 1))
        LEFT JOIN LATERAL (
          SELECT tt."ticketId" FROM "TicketTags" tt
           WHERE tt."ticketId" = f."id"
             AND tt."tagId" IN ${COLUNAS_DE_FECHAMENTO_SQL("f", companyId)}
           LIMIT 1
        ) fc ON TRUE
    )`;
};

/** A condição "fechou" sobre uma linha da CTE `funil`. */
export const FECHOU_SQL = (a = "a"): string =>
  `((${a}."naColuna" AND ${a}.motivo IS DISTINCT FROM 'perda') OR ${a}.motivo = 'ganho')`;

/** Termina SEM vírgula, como os outros `*Select` do módulo. */
export const funilSelect = (): string => `
      (SELECT json_build_object(
         'arrived',      count(*),
         'scheduled',    count(*) FILTER (WHERE a.agendou),
         'won',          count(*) FILTER (WHERE ${FECHOU_SQL("a")}),
         'wonScheduled', count(*) FILTER (WHERE a.agendou AND ${FECHOU_SQL("a")}),
         'wonByColumn',  count(*) FILTER (WHERE a."naColuna" AND a.motivo IS DISTINCT FROM 'ganho' AND a.motivo IS DISTINCT FROM 'perda'),
         'wonAiOnly',    count(*) FILTER (WHERE a."soIa" AND ${FECHOU_SQL("a")}),
         'wonInPeriod',  count(*) FILTER (WHERE a."fechouNoPeriodo" AND a.motivo IS DISTINCT FROM 'perda'),
         'noShow',       count(*) FILTER (WHERE a."noShow"),
         'noShowWon',    count(*) FILTER (WHERE a."noShow" AND ${FECHOU_SQL("a")}),
         'noShowRescheduled', count(*) FILTER (WHERE a."reagendou"),
         'lost',         count(*) FILTER (WHERE a.motivo = 'perda'),
         'walkIn',       count(*) FILTER (WHERE a."vaiSemAgendar" AND NOT a.agendou),
         'walkInWon',    count(*) FILTER (WHERE a."vaiSemAgendar" AND NOT a.agendou AND ${FECHOU_SQL("a")}),
         'walkInByTeam', count(*) FILTER (WHERE a."vaiSemAgendarEquipe" AND NOT a.agendou),
         'buyIntent',    count(*) FILTER (WHERE a."intencaoCompra"),
         'buyIntentWon', count(*) FILTER (WHERE a."intencaoCompra" AND ${FECHOU_SQL("a")}),
         'qualified',          count(*) FILTER (WHERE a."qualificado"),
         'qualifiedScheduled', count(*) FILTER (WHERE a."qualificado" AND a.agendou),
         'qualifiedWalkIn',    count(*) FILTER (WHERE a."qualificado" AND a."vaiSemAgendar" AND NOT a.agendou),
         'qualifiedWon',       count(*) FILTER (WHERE a."qualificado" AND ${FECHOU_SQL("a")})
       ) FROM funil a) AS "funnel"`;

export interface FunilDoPeriodo {
  /** chegaram no período */
  arrived: number;
  /** dos que chegaram, agendaram (qualquer data) */
  scheduled: number;
  /** dos que chegaram, fecharam (coluna de fechamento ou motivo Ganho) */
  won: number;
  /** fecharam E tinham agendado */
  wonScheduled: number;
  /** fecharam só pela coluna, sem motivo */
  wonByColumn: number;
  /** fecharam sem nenhuma mensagem de pessoa (só a FixIA respondeu) */
  wonAiOnly: number;
  /** dos que chegaram, fecharam DENTRO do período (produção da semana) */
  wonInPeriod: number;
  /** passaram pela coluna "Não compareceu" (evento), qualquer data */
  noShow: number;
  /** faltaram e mesmo assim fecharam depois */
  noShowWon: number;
  /** faltaram e voltaram para "Agendado" depois (remarcaram) */
  noShowRescheduled: number;
  /** noShow ÷ scheduled, em %, ou null */
  noShowRate: number | null;
  /** lost ÷ arrived, em %, ou null */
  lostRate: number | null;
  /** motivo Perda explícito */
  lost: number;
  /** passaram por "Vai sem agendar" e NÃO agendaram (fora da taxa de agendamento) */
  walkIn: number;
  /** desses, quantos fecharam */
  walkInWon: number;
  /** dos walkIn, os que uma PESSOA moveu para a coluna e o agente nunca moveu (28/11/2026) */
  walkInByTeam: number;
  /** walkIn ÷ arrived, em %, ou null */
  walkInRate: number | null;
  /** dos que chegaram, ganharam a etiqueta "Venda" (quiseram COMPRAR) */
  buyIntent: number;
  /** desses, quantos fecharam */
  buyIntentWon: number;
  /** buyIntent ÷ arrived, em %, ou null */
  buyIntentRate: number | null;
  /** dos que chegaram, têm a etiqueta "QUALIFICADO" (querem serviço ou produto) */
  qualified: number;
  /** qualificados que agendaram */
  qualifiedScheduled: number;
  /** qualificados que disseram que vão sem agendar (e não agendaram) */
  qualifiedWalkIn: number;
  /** qualificados que fecharam */
  qualifiedWon: number;
  /** qualified ÷ arrived, em %, ou null */
  qualifiedRate: number | null;
  /** qualifiedScheduled ÷ qualified, em %, ou null sem qualificado */
  qualifiedScheduledRate: number | null;
  /** qualifiedWon ÷ qualified, em %, ou null sem qualificado */
  qualifiedWonRate: number | null;
  /** scheduled ÷ arrived, em %, ou null sem chegada */
  scheduledRate: number | null;
  /** won ÷ arrived, em %, ou null */
  wonRate: number | null;
  /** wonScheduled ÷ scheduled, em %, ou null sem agendado */
  wonOfScheduledRate: number | null;
}

export const resumirFunil = (raw: any): FunilDoPeriodo | null => {
  if (!raw) return null;
  const n = (v: any) => Number(v || 0);
  const arrived = n(raw.arrived);
  const scheduled = n(raw.scheduled);
  const won = n(raw.won);
  const wonScheduled = n(raw.wonScheduled);
  return {
    arrived,
    scheduled,
    won,
    wonScheduled,
    wonByColumn: n(raw.wonByColumn),
    wonAiOnly: n(raw.wonAiOnly),
    wonInPeriod: n(raw.wonInPeriod),
    noShow: n(raw.noShow),
    noShowWon: n(raw.noShowWon),
    noShowRescheduled: n(raw.noShowRescheduled),
    noShowRate: taxaDeAgendamento(n(raw.noShow), scheduled),
    lostRate: taxaDeAgendamento(n(raw.lost), arrived),
    lost: n(raw.lost),
    walkIn: n(raw.walkIn),
    walkInWon: n(raw.walkInWon),
    walkInByTeam: n(raw.walkInByTeam),
    walkInRate: taxaDeAgendamento(n(raw.walkIn), arrived),
    buyIntent: n(raw.buyIntent),
    buyIntentWon: n(raw.buyIntentWon),
    buyIntentRate: taxaDeAgendamento(n(raw.buyIntent), arrived),
    qualified: n(raw.qualified),
    qualifiedScheduled: n(raw.qualifiedScheduled),
    qualifiedWalkIn: n(raw.qualifiedWalkIn),
    qualifiedWon: n(raw.qualifiedWon),
    qualifiedRate: taxaDeAgendamento(n(raw.qualified), arrived),
    qualifiedScheduledRate: taxaDeAgendamento(n(raw.qualifiedScheduled), n(raw.qualified)),
    qualifiedWonRate: taxaDeAgendamento(n(raw.qualifiedWon), n(raw.qualified)),
    scheduledRate: taxaDeAgendamento(scheduled, arrived),
    wonRate: taxaDeAgendamento(won, arrived),
    wonOfScheduledRate: taxaDeAgendamento(wonScheduled, scheduled)
  };
};
