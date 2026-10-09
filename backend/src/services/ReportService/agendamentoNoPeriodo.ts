import { NOME_DO_CAMPO_DE_AGENDAMENTO, NOME_DA_ETIQUETA_DE_AGENDAMENTO, taxaDeAgendamento } from "./agendamento";
import { taxaDeFechamento } from "../../helpers/resultadoDoMotivo";
import {
  COLUNAS_DE_FECHAMENTO_SQL,
  NOME_DE_FECHAMENTO_RE,
  NOME_NEGADO_RE
} from "./fechamentoPorOrigem";

/*
 * "Quantos AGENDARAM no período, de quantos CONVERSARAM no período" — a régua
 * por EVENTO (07/10/2026), ao lado da régua por cohort (`agendamento.ts`).
 *
 * O cartão antigo conta tickets CRIADOS no período que, em algum momento,
 * viraram agendamento. Isso deixa de fora quem já tinha ticket de antes e
 * agendou agora — na INFOLAN, 65 agendamentos no mês pelo cohort contra 101
 * em 14 dias nos logs do agente. E divide por "tickets novos", quando a
 * pergunta do dono é "de quem falou comigo, quantos marcaram".
 *
 * Aqui o numerador é o EVENTO: o campo "Data de agendamento" CRIADO no
 * período (é o agente que o escreve ao agendar) ou o card que ENTROU na coluna
 * "Agendado" no período (TicketEvents column_changed — a pessoa que arrasta). O
 * denominador é `withActivity`, o mesmo do cartão "Com conversa no período".
 *
 * Fonte: "pela FixIA" = tem o campo; "pela equipe" = só a coluna. O campo
 * também pode ser preenchido à mão no card, então "FixIA" é "campo", não
 * "autoria provada" — a tabela não guarda quem escreveu.
 */

const janelaDe = (
  alias: string,
  dateFrom?: string,
  dateTo?: string
): string[] => {
  const j: string[] = [];
  if (dateFrom) j.push(`${alias}."createdAt" >= '${dateFrom} 00:00:00-03:00'`);
  if (dateTo) j.push(`${alias}."createdAt" <= '${dateTo} 23:59:59.999-03:00'`);
  return j;
};

/**
 * Select JSON `scheduledInPeriod` = { total, pelaFixia, pelaEquipe, soIa }.
 * `whereSemData` é o recorte do relatório SEM datas, escrito sobre o alias
 * "Ticket" (mesma convenção do `movimentoSelect`). Sem período → NULL.
 */
export const agendamentoNoPeriodoSelect = (
  companyId: number,
  whereSemData: string,
  dateFrom?: string,
  dateTo?: string
): string => {
  const jc = janelaDe("cf", dateFrom, dateTo);
  const je = janelaDe("te", dateFrom, dateTo);
  if (!jc.length) return `NULL::json AS "scheduledInPeriod"`;
  return `(
      SELECT json_build_object(
               'total', count(DISTINCT ev."ticketId"),
               'pelaFixia', count(DISTINCT ev."ticketId") FILTER (WHERE ev."fonte" = 'campo'),
               -- "Só com a FixIA" = NENHUMA resposta humana (CRM ou celular) no
               -- atendimento. Era "ticket sem dono" (userId NULL): no Igor 463 dos
               -- 465 tickets da semana têm dono por automação, e o cartão dizia
               -- "agendaram só com a FixIA: 0" com 27 agendados pela IA (08/10).
               'soIa', count(DISTINCT ev."ticketId") FILTER (WHERE NOT EXISTS (
                 SELECT 1 FROM "Messages" m
                  WHERE m."ticketId" = ev."ticketId"
                    AND m."companyId" = ${companyId}
                    AND m."fromMe" AND NOT m."importedHistory"
                    AND m."origin" IN ('user','phone')))
             )
        FROM (
          SELECT cf."ticketId", 'campo' AS "fonte", "Ticket"."userId"
            FROM "TicketCustomFields" cf
            JOIN "Tickets" AS "Ticket" ON "Ticket"."id" = cf."ticketId"
           WHERE ${whereSemData}
             AND cf."companyId" = ${companyId}
             AND lower(btrim(cf."name")) = '${NOME_DO_CAMPO_DE_AGENDAMENTO}'
             AND ${jc.join(" AND ")}
          UNION ALL
          SELECT te."ticketId", 'coluna' AS "fonte", "Ticket"."userId"
            FROM "TicketEvents" te
            JOIN "Tickets" AS "Ticket" ON "Ticket"."id" = te."ticketId"
           WHERE ${whereSemData}
             AND te."companyId" = ${companyId}
             AND te."type" = 'column_changed'
             AND lower(btrim(te."payload"->>'toTagName')) = '${NOME_DA_ETIQUETA_DE_AGENDAMENTO}'
             AND ${je.join(" AND ")}
        ) ev
    ) AS "scheduledInPeriod"`;
};

/**
 * Select JSON `closeOutcome` = { closed, withReason, won, lost, neutral,
 * wonByColumn }: atendimentos FINALIZADOS no período (evento `closed`), com o
 * resultado do motivo. É a taxa de fechamento GERAL — a que existia só cobria
 * leads com origem de campanha. Sem período → NULL.
 *
 * MESMA régua do cartão "Fecharam, vindos de campanha" (`RESULTADO_FINAL_SQL`,
 * 09/10/2026): motivo Ganho/Perda manda; sem motivo (ou neutro), card na
 * coluna de fechamento do funil ("Serviço finalizado", "Fechado"...) é GANHO.
 * Antes este cartão só lia o motivo e o de campanha lia motivo + coluna: na
 * INFOLAN (01–08/10) a tela dizia "3,2%" aqui e "13%" ali para a mesma
 * semana. `wonByColumn` é a parcela que veio só da coluna, para a dica dizer
 * de onde o ganho saiu.
 *
 * "Finalizado no período" são DUAS fontes, em UNION: o evento `closed` OU a
 * ENTRADA do card numa coluna de fechamento (`TicketTags.createdAt`, a mesma
 * data que `vendasPorFechamento` usa). Só o evento não basta: a equipe arrasta
 * o card para "Serviço finalizado" e não clica em finalizar — na INFOLAN, 42
 * cards entraram na coluna na semana e 40 não tinham evento nenhum; com a
 * régua da coluna lida só sobre os 160 com evento, "pela coluna" dava 0.
 */
export const fechamentoNoPeriodoSelect = (
  companyId: number,
  whereSemData: string,
  dateFrom?: string,
  dateTo?: string
): string => {
  const j = janelaDe("te", dateFrom, dateTo);
  if (!j.length) return `NULL::json AS "closeOutcome"`;
  return `(
      SELECT json_build_object(
               'closed', count(DISTINCT f."ticketId"),
               'withReason', count(DISTINCT f."ticketId") FILTER (WHERE f."outcome" IS NOT NULL),
               'won', count(DISTINCT f."ticketId") FILTER (WHERE f."outcome" = 'ganho'),
               'lost', count(DISTINCT f."ticketId") FILTER (WHERE f."outcome" = 'perda'),
               'neutral', count(DISTINCT f."ticketId") FILTER (WHERE f."outcome" = 'neutro'),
               'wonByColumn', count(DISTINCT f."ticketId") FILTER (WHERE f."pelaColuna")
             )
        FROM (
          SELECT ev."ticketId",
                 -- motivo Ganho/Perda manda; sem ele, a coluna de fechamento é ganho
                 CASE WHEN motivo."outcome" IN ('ganho','perda') THEN motivo."outcome"
                      WHEN fc."ticketId" IS NOT NULL THEN 'ganho'
                      ELSE motivo."outcome" END AS "outcome",
                 (fc."ticketId" IS NOT NULL
                    AND motivo."outcome" IS DISTINCT FROM 'ganho'
                    AND motivo."outcome" IS DISTINCT FROM 'perda') AS "pelaColuna"
            FROM (
              SELECT te."ticketId"
                FROM "TicketEvents" te
               WHERE te."companyId" = ${companyId}
                 AND te."type" = 'closed'
                 AND ${j.join(" AND ")}
              UNION
              SELECT tt."ticketId"
                FROM "TicketTags" tt
                JOIN "Tags" tg ON tg."id" = tt."tagId"
                JOIN "Pipelines" pt ON pt."id" = tg."pipelineId"
               WHERE tg."companyId" = ${companyId}
                 AND tg."kanban" = 1
                 AND (tg."id" = pt."closedTagId"
                      OR (lower(btrim(tg."name")) ~ '${NOME_DE_FECHAMENTO_RE}'
                          AND lower(btrim(tg."name")) !~ '${NOME_NEGADO_RE}'))
                 AND ${janelaDe("tt", dateFrom, dateTo).join(" AND ")}
            ) ev
            JOIN "Tickets" AS "Ticket" ON "Ticket"."id" = ev."ticketId"
            LEFT JOIN "TicketCloseReasons" cr ON cr."id" = "Ticket"."closeReasonId"
            CROSS JOIN LATERAL (
              SELECT CASE WHEN "Ticket"."closeReasonId" IS NULL AND "Ticket"."closeReason" IS NULL THEN NULL
                          ELSE coalesce(cr."outcome", 'neutro') END AS "outcome"
            ) motivo
            LEFT JOIN "Pipelines" p
              ON p."id" = coalesce(
                   "Ticket"."pipelineId",
                   (SELECT pp."id" FROM "Pipelines" pp
                     WHERE pp."companyId" = ${companyId}
                     ORDER BY pp."position" ASC, pp."id" ASC
                     LIMIT 1))
            LEFT JOIN LATERAL (
              SELECT tt."ticketId" FROM "TicketTags" tt
               WHERE tt."ticketId" = "Ticket"."id"
                 AND tt."tagId" IN ${COLUNAS_DE_FECHAMENTO_SQL("Ticket", companyId)}
               LIMIT 1
            ) fc ON TRUE
           WHERE ${whereSemData}
        ) f
    ) AS "closeOutcome"`;
};

export interface AgendamentoNoPeriodo {
  total: number;
  byAgent: number;
  byTeam: number;
  aiOnly: number;
}

export interface FechamentoNoPeriodo {
  closed: number;
  withReason: number;
  won: number;
  lost: number;
  neutral: number;
  /** ganhos que vieram SÓ da coluna de fechamento (sem motivo Ganho/Perda) */
  wonByColumn: number;
  /** ganho ÷ (ganho + perda), em %, ou null sem classificados */
  rate: number | null;
}

const n = (v: any) => Number(v) || 0;

export const resumirAgendamentoNoPeriodo = (raw: any): AgendamentoNoPeriodo | null => {
  if (raw === null || raw === undefined) return null;
  const total = n(raw.total), byAgent = n(raw.pelaFixia);
  // "pela equipe" = entrou na coluna sem o campo — é o que sobra do DISTINCT.
  return { total, byAgent, byTeam: Math.max(0, total - byAgent), aiOnly: n(raw.soIa) };
};

/** A taxa por evento: agendaram no período ÷ conversaram no período. */
export const taxaPorAtividade = (
  agendaram: AgendamentoNoPeriodo | null,
  withActivity: number | null
): number | null => {
  if (!agendaram || withActivity === null) return null;
  return taxaDeAgendamento(agendaram.total, withActivity);
};

export const resumirFechamentoNoPeriodo = (raw: any): FechamentoNoPeriodo | null => {
  if (raw === null || raw === undefined) return null;
  const won = n(raw.won), lost = n(raw.lost);
  return { closed: n(raw.closed), withReason: n(raw.withReason), won, lost, neutral: n(raw.neutral), wonByColumn: n(raw.wonByColumn), rate: taxaDeFechamento(won, won + lost) };
};
