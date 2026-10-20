/**
 * A origem dos leads AO LONGO do período, e não só somada (2026-10-20).
 *
 * Caso que motivou: na IBTECH os anúncios de WhatsApp da Meta pararam de trazer
 * lead em 07/10, e o relatório de 01/10 a 20/10 mostrava "89 vieram da Meta" —
 * um número certo que escondia duas semanas sem lead nenhum (95 dos 100
 * entraram até 06/10). E outros 11 eram clientes antigos que voltaram pelo
 * anúncio: o relatório corta por ABERTURA do atendimento, e eles ficavam de
 * fora sem nada dizendo isso.
 *
 * Três respostas, uma por pergunta:
 *
 * - `dailyOrigin`: leads por dia e por origem, sobre os MESMOS atendimentos da
 *   tela (`filtered` + a CTE `origem`, a régua do cartão de campanha).
 * - `returningByPlatform`: quem já tinha atendimento e voltou pela origem
 *   dentro do período. Respeita os filtros da tela (é o `whereSemData`), menos
 *   a data de abertura — que é justamente o que os põe de fora.
 * - `lastLeadByPlatform`: o último lead de cada origem na empresa inteira, e
 *   quantos ela trouxe nos 30 dias anteriores a ele. É o que permite à tela
 *   avisar "parou", e por isso NÃO depende do período escolhido: quem olha
 *   setembro também precisa saber que a Meta parou ontem.
 */

import { PLATAFORMA_SQL, TEM_ORIGEM_SQL } from "./fechamentoPorOrigem";

/** Plataformas com série própria no gráfico; as outras somam em "outras". */
const COM_SERIE = ["meta", "google"];

const lista = COM_SERIE.map(p => `'${p}'`).join(",");

/** Precisa da CTE `origem` (fechamentoPorOrigem.origemCte) antes. */
export const origemPorDiaSelect = (): string => `
      (SELECT coalesce(json_agg(d ORDER BY d.dia), '[]'::json) FROM (
        SELECT f."createdAt"::date AS dia,
               count(*) FILTER (WHERE og.plataforma = 'meta')   AS meta,
               count(*) FILTER (WHERE og.plataforma = 'google') AS google,
               count(*) FILTER (WHERE og."id" IS NOT NULL
                                  AND og.plataforma NOT IN (${lista})) AS outras,
               count(*) FILTER (WHERE og."id" IS NULL) AS sem_origem
        FROM filtered f
        LEFT JOIN origem og ON og."id" = f."id"
        GROUP BY 1
      ) d) AS "dailyOrigin"`;

/**
 * Clientes antigos que voltaram por uma origem no período.
 *
 * Sem data inicial não existe "antigo", e devolve nulo. A data já chegou
 * validada por quem chama (`isDate`), como no `movimentoSelect`.
 */
export const voltaramSelect = (
  whereSemData: string,
  dateFrom?: string,
  dateTo?: string
): string => {
  if (!dateFrom) return `NULL::json AS "returningByPlatform"`;

  const de = `'${dateFrom} 00:00:00-03:00'`;
  const ate = dateTo ? `AND x."em" <= '${dateTo} 23:59:59.999-03:00'` : "";

  return `
      (SELECT coalesce(json_agg(v ORDER BY v.total DESC), '[]'::json) FROM (
        SELECT x.plataforma, count(DISTINCT x."ticketId") AS total
        FROM (
          SELECT r."ticketId", 'meta' AS plataforma, r."createdAt" AS "em"
            FROM "TicketReferrals" r
          UNION ALL
          SELECT o."ticketId", o.plataforma, o."createdAt" AS "em"
            FROM "TicketOrigins" o
           WHERE NOT EXISTS (SELECT 1 FROM "TicketReferrals" r3
                              WHERE r3."ticketId" = o."ticketId")
        ) x
        JOIN "Tickets" AS "Ticket" ON "Ticket"."id" = x."ticketId"
        WHERE ${whereSemData}
          AND "Ticket"."createdAt" < ${de}
          AND x."em" >= ${de} ${ate}
        GROUP BY 1
      ) v) AS "returningByPlatform"`;
};

/**
 * O ritmo de cada origem na empresa inteira: o último lead, quantos entraram
 * nos últimos 7 dias e quantos nos 28 anteriores a eles.
 *
 * "Último lead" sozinho não serve: na IBTECH a Meta trouxe 5 leads entre 07/10
 * e 20/10 contra ~250 por semana antes, e o último era de hoje — um aviso por
 * "dias sem lead" nunca dispararia. O que mostra a parada é o RITMO.
 */
export const ultimoLeadSelect = (companyId: number): string => `
      (SELECT coalesce(json_agg(u), '[]'::json) FROM (
        SELECT z.plataforma,
               max(z."createdAt") AS ultimo,
               count(*) FILTER (WHERE z."createdAt" > now() - interval '7 days') AS ult7,
               count(*) FILTER (WHERE z."createdAt" <= now() - interval '7 days') AS ant28
        FROM (
          -- A MESMA régua da tela (PLATAFORMA_SQL: a Meta vence quando há
          -- referral, a origem manual vence as duas) e a data de ABERTURA do
          -- atendimento. Contar por TicketOrigins."createdAt" pegava as origens
          -- gravadas em lote ao confirmar uma regra (1.959 numa semana na
          -- IBTECH) e as frases de abertura dos anúncios da Meta, que também
          -- estão cadastradas como regra.
          SELECT ${PLATAFORMA_SQL("tk", "r", "o")} AS plataforma, tk."createdAt"
            FROM "Tickets" tk
            LEFT JOIN "TicketReferrals" r ON r."ticketId" = tk."id"
            LEFT JOIN "TicketOrigins"   o ON o."ticketId" = tk."id"
           WHERE tk."companyId" = ${Number(companyId)}
             AND NOT tk."importedHistory"
             AND tk."createdAt" > now() - interval '35 days'
             AND ${TEM_ORIGEM_SQL("tk", "r", "o")}
        ) z
        WHERE z.plataforma IS NOT NULL AND z.plataforma <> 'outro'
        GROUP BY 1
      ) u) AS "lastLeadByPlatform"`;

const n = (v: any): number => Number(v) || 0;

export const resumirOrigemPorDia = (linhas: any[]) =>
  (linhas || []).map(d => ({
    date: d.dia,
    meta: n(d.meta),
    google: n(d.google),
    other: n(d.outras),
    none: n(d.sem_origem)
  }));

export const resumirVoltaram = (linhas: any[] | null) =>
  linhas === null || linhas === undefined
    ? null
    : linhas.map(v => ({ platform: v.plataforma, total: n(v.total) }));

/**
 * Uma origem "caiu" quando a última semana trouxe menos de um quarto da média
 * semanal das 4 anteriores, e essa média era de pelo menos 10 leads. Abaixo
 * disso a variação de uma semana para outra é normal, e um aviso que aparece à
 * toa vira ruído que se aprende a ignorar.
 */
export const MINIMO_POR_SEMANA = 10;
export const FRACAO_DA_QUEDA = 0.25;

export const resumirUltimoLead = (linhas: any[]) =>
  (linhas || []).map(u => {
    const ult7 = n(u.ult7);
    const mediaSemanal = Math.round((n(u.ant28) / 4) * 10) / 10;
    return {
      platform: u.plataforma,
      lastAt: u.ultimo ? new Date(u.ultimo).toISOString() : null,
      last7d: ult7,
      weeklyAverageBefore: mediaSemanal,
      dropped: mediaSemanal >= MINIMO_POR_SEMANA && ult7 < mediaSemanal * FRACAO_DA_QUEDA
    };
  });
