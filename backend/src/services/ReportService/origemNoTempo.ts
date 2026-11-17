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

import {
  ANUNCIO_ID_SQL,
  PLATAFORMA_SQL,
  ROTULO_SQL,
  TEM_ORIGEM_SQL
} from "./fechamentoPorOrigem";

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
 *
 * ## Os detalhes do aviso (2026-11-17)
 *
 * "Caiu" sozinho mandava a pessoa investigar o que o banco já sabia. Na IBTECH
 * de 17/11 (3 na semana contra 211,8): parou em 09/11, os 7 anúncios juntos, e
 * era a segunda vez em seis semanas. Por isso a mesma leitura devolve também:
 *
 * - `dias`: leads por dia nos últimos 120 dias — de onde saem o dia em que
 *   caiu e as quedas anteriores (a regra do aviso reaplicada no passado, que
 *   precisa de 35 dias de recuo para cada dia avaliado);
 * - `campanhas`: cada anúncio/campanha que trazia lead (2+ por semana), antes
 *   e agora — tudo parar junto aponta para a conta (saldo, pagamento, pausa);
 *   um só parar aponta para o anúncio;
 * - o mês atual até hoje contra o mesmo trecho do mês passado e ele inteiro.
 *
 * `ult7`/`ant28` continuam contados nos mesmos 35 dias de antes: o número do
 * aviso não muda. O dia é o de Brasília, como o `-03:00` do `voltaramSelect`.
 */
const FUSO = "America/Sao_Paulo";

/**
 * Quantos dias de leads o ritmo lê. A regra do aviso precisa de 35 dias de
 * recuo; com 120 dá para reaplicá-la a cada um dos últimos 85 dias e dizer
 * "é a 2ª queda em 3 meses".
 */
export const JANELA_DIAS = 120;

/** Anúncio/campanha que "trazia lead": 2 ou mais por semana nas 4 semanas. */
export const MINIMO_DA_CAMPANHA_28D = 8;

export const ultimoLeadSelect = (companyId: number): string => `
      (WITH z AS (
          -- A MESMA régua da tela (PLATAFORMA_SQL: a Meta vence quando há
          -- referral, a origem manual vence as duas) e a data de ABERTURA do
          -- atendimento. Contar por TicketOrigins."createdAt" pegava as origens
          -- gravadas em lote ao confirmar uma regra (1.959 numa semana na
          -- IBTECH) e as frases de abertura dos anúncios da Meta, que também
          -- estão cadastradas como regra.
          SELECT ${PLATAFORMA_SQL("tk", "r", "o")} AS plataforma,
                 coalesce(${ANUNCIO_ID_SQL("tk", "r", "o")},
                          ${ROTULO_SQL("tk", "r", "o")}) AS chave,
                 ${ROTULO_SQL("tk", "r", "o")} AS rotulo,
                 tk."createdAt",
                 (tk."createdAt" AT TIME ZONE '${FUSO}')::date AS dia
            FROM "Tickets" tk
            LEFT JOIN "TicketReferrals" r ON r."ticketId" = tk."id"
            LEFT JOIN "TicketOrigins"   o ON o."ticketId" = tk."id"
           WHERE tk."companyId" = ${Number(companyId)}
             AND NOT tk."importedHistory"
             AND tk."createdAt" > now() - interval '${JANELA_DIAS} days'
             AND ${TEM_ORIGEM_SQL("tk", "r", "o")}
        ), h AS (
          SELECT (now() AT TIME ZONE '${FUSO}')::date AS hoje
        )
        SELECT coalesce(json_agg(u), '[]'::json) FROM (
        SELECT z.plataforma,
               max(z."createdAt") AS ultimo,
               count(*) FILTER (WHERE z."createdAt" > now() - interval '7 days') AS ult7,
               count(*) FILTER (WHERE z."createdAt" <= now() - interval '7 days'
                                  AND z."createdAt" > now() - interval '35 days') AS ant28,
               h.hoje,
               count(*) FILTER (WHERE z.dia >= date_trunc('month', h.hoje)) AS mes_atual,
               count(*) FILTER (WHERE z.dia >= date_trunc('month', h.hoje) - interval '1 month'
                                  AND z.dia <  date_trunc('month', h.hoje)) AS mes_passado,
               count(*) FILTER (WHERE z.dia >= date_trunc('month', h.hoje) - interval '1 month'
                                  AND z.dia <  date_trunc('month', h.hoje)
                                  AND extract(day FROM z.dia) <= extract(day FROM h.hoje)) AS mes_passado_ate_o_dia,
               (SELECT json_agg(json_build_object('dia', d.dia, 'n', d.n) ORDER BY d.dia)
                  FROM (SELECT z2.dia, count(*) AS n FROM z z2
                         WHERE z2.plataforma = z.plataforma GROUP BY 1) d) AS dias,
               (SELECT json_agg(c) FROM (
                  SELECT mode() WITHIN GROUP (ORDER BY z3.rotulo) AS rotulo,
                         count(*) FILTER (WHERE z3."createdAt" > now() - interval '7 days') AS ult7,
                         count(*) FILTER (WHERE z3."createdAt" <= now() - interval '7 days') AS ant28
                    FROM z z3
                   WHERE z3.plataforma = z.plataforma
                     AND z3."createdAt" > now() - interval '35 days'
                   GROUP BY z3.chave
                  HAVING count(*) FILTER (WHERE z3."createdAt" <= now() - interval '7 days') >= ${MINIMO_DA_CAMPANHA_28D}
                   ORDER BY 3 DESC
                   LIMIT 30) c) AS campanhas
          FROM z CROSS JOIN h
         WHERE z.plataforma IS NOT NULL AND z.plataforma <> 'outro'
         GROUP BY z.plataforma, h.hoje
        HAVING max(z."createdAt") > now() - interval '35 days'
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

const DIA_MS = 24 * 60 * 60 * 1000;
const paraDia = (iso: string): number =>
  Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
const paraIso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Leads por dia, do mais antigo ao de hoje, com zero onde não entrou nada. */
const serieDiaria = (dias: any[], hoje: string): number[] => {
  const porDia = new Map<string, number>();
  (dias || []).forEach(d => porDia.set(String(d.dia).slice(0, 10), n(d.n)));
  const fim = paraDia(hoje);
  const serie: number[] = [];
  for (let i = JANELA_DIAS - 1; i >= 0; i -= 1) {
    serie.push(porDia.get(paraIso(fim - i * DIA_MS)) || 0);
  }
  return serie;
};

const soma = (serie: number[], de: number, ate: number): number => {
  let total = 0;
  for (let i = Math.max(de, 0); i <= ate; i += 1) total += serie[i] || 0;
  return total;
};

/**
 * O dia em que caiu, olhando os 35 dias até `fim` (a janela do aviso): o corte
 * que melhor separa "o ritmo de antes" de "o ritmo de depois" (o ponto de
 * mudança de duas taxas de Poisson), só entre os cortes em que o depois ficou
 * abaixo de um quarto do antes. Devolve o índice do primeiro dia fraco, ou
 * nulo quando nenhum corte separa os dois ritmos.
 *
 * Andar para trás "enquanto o dia foi fraco" datava certo a IBTECH (30 por dia
 * → zero) e errado a loja de 4 por dia: um lead solto no meio da parada já era
 * um quarto do dia normal, e a queda de 09/11 saía como "caiu ontem" — com a
 * de 09/11 contada de novo como queda anterior (medido nas 65 empresas, 17/11).
 */
const verossimilhanca = (total: number, dias: number): number =>
  total > 0 ? total * Math.log(total / dias) : 0;

const diaDaQueda = (serie: number[], fim: number): number | null => {
  const ini = Math.max(fim - 34, 0);
  let melhor: number | null = null;
  let melhorValor = -Infinity;
  for (let s = ini + 7; s <= fim; s += 1) {
    const diasAntes = s - ini;
    const diasDepois = fim - s + 1;
    const antes = soma(serie, ini, s - 1);
    const depois = soma(serie, s, fim);
    const caiu =
      antes > 0 && depois / diasDepois < (antes / diasAntes) * FRACAO_DA_QUEDA;
    if (caiu) {
      const valor =
        verossimilhanca(antes, diasAntes) + verossimilhanca(depois, diasDepois);
      if (valor > melhorValor) {
        melhorValor = valor;
        melhor = s;
      }
    }
  }
  return melhor;
};

/**
 * As quedas ANTERIORES: a regra do aviso reaplicada a cada dia do passado (os
 * 7 dias até ele contra os 28 anteriores). Dias seguidos em que ela dispararia
 * são uma queda só; duas sequências a menos de uma semana uma da outra também —
 * e a que encosta na queda atual é a própria queda atual, não uma anterior.
 */
const quedasAntes = (serie: number[], antesDe: number): number[] => {
  const quedas: { inicio: number; ultimoDisparo: number }[] = [];
  for (let d = 34; d < antesDe; d += 1) {
    const media = soma(serie, d - 34, d - 7) / 4;
    const disparou =
      media >= MINIMO_POR_SEMANA &&
      soma(serie, d - 6, d) < media * FRACAO_DA_QUEDA;
    if (disparou) {
      const ultima = quedas[quedas.length - 1];
      if (ultima && d - ultima.ultimoDisparo <= 7) {
        ultima.ultimoDisparo = d;
      } else {
        quedas.push({ inicio: diaDaQueda(serie, d) ?? d, ultimoDisparo: d });
      }
    }
  }
  return quedas
    .filter(q => antesDe - q.ultimoDisparo > 7)
    .map(q => q.inicio);
};

/**
 * Tudo parou junto ou foi um anúncio só? Só afirma com 2+ campanhas que
 * traziam lead: com uma, "todas pararam" não diz nada além do próprio aviso.
 */
const resumirCampanhas = (linhas: any[]) => {
  const ativas = (linhas || []).map(c => {
    const antes = Math.round((n(c.ant28) / 4) * 10) / 10;
    return {
      label: String(c.rotulo || "").slice(0, 80),
      weeklyAverageBefore: antes,
      last7d: n(c.ult7),
      caiu: n(c.ult7) < antes * FRACAO_DA_QUEDA
    };
  });
  if (ativas.length < 2) return null;
  const caidas = ativas.filter(c => c.caiu);
  if (!caidas.length) return null;
  const { label, weeklyAverageBefore, last7d } = caidas[0];
  return {
    active: ativas.length,
    dropped: caidas.length,
    top: { label, weeklyAverageBefore, last7d }
  };
};

export const resumirUltimoLead = (linhas: any[]) =>
  (linhas || []).map(u => {
    const ult7 = n(u.ult7);
    const mediaSemanal = Math.round((n(u.ant28) / 4) * 10) / 10;
    const dropped =
      mediaSemanal >= MINIMO_POR_SEMANA && ult7 < mediaSemanal * FRACAO_DA_QUEDA;

    const base = {
      platform: u.plataforma,
      lastAt: u.ultimo ? new Date(u.ultimo).toISOString() : null,
      last7d: ult7,
      weeklyAverageBefore: mediaSemanal,
      dropped,
      // O mês até hoje contra o mesmo trecho do mês passado e ele inteiro.
      // Vai para toda origem, não só a que caiu: é comparação, não alarme.
      month: u.hoje
        ? {
            current: n(u.mes_atual),
            previousSamePeriod: n(u.mes_passado_ate_o_dia),
            previousFull: n(u.mes_passado)
          }
        : null
    };
    if (!dropped || !u.hoje) return base;

    const serie = serieDiaria(u.dias, u.hoje);
    const hojeIdx = serie.length - 1;
    const inicio = diaDaQueda(serie, hojeIdx);
    const anteriores = quedasAntes(serie, inicio ?? hojeIdx);
    const diaDe = (idx: number) =>
      paraIso(paraDia(u.hoje) - (hojeIdx - idx) * DIA_MS);

    return {
      ...base,
      // Quando caiu e há quantos dias; nulo quando não dá para datar.
      stoppedOn: inicio === null ? null : diaDe(inicio),
      daysStopped: inicio === null ? null : hojeIdx - inicio,
      // Quantos leads a menos na semana, pelo ritmo de antes.
      missedLast7d: Math.max(Math.round(mediaSemanal - ult7), 0),
      campaigns: resumirCampanhas(u.campanhas),
      previousDrops: anteriores.length,
      previousStoppedOn: anteriores.length
        ? diaDe(anteriores[anteriores.length - 1])
        : null
    };
  });
