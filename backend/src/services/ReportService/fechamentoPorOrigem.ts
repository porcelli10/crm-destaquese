import {
  RESULTADO_PADRAO,
  taxaDeFechamento
} from "../../helpers/resultadoDoMotivo";
import { toNumber } from "./messageTimes";

/*
 * O cruzamento entre DE ONDE o lead veio e COMO o atendimento dele terminou.
 *
 * As duas metades já existiam separadas — a plataforma de origem no resumo, o
 * motivo de finalização num gráfico próprio — e nenhuma das duas responde a
 * pergunta que traz alguém a esta tela: **em qual anúncio vale a pena pôr mais
 * dinheiro?** Volume de lead não responde (o canal que traz mais gente pode ser
 * o que menos fecha), e o motivo sozinho também não (ele não sabe de onde veio).
 *
 * Medido na produção em 2026-08-28, antes de escrever:
 *
 * | plataforma | leads | fechados | com motivo |
 * |---|---|---|---|
 * | meta   | 1.373 | 863 | 201 |
 * | google |   621 | 606 |  54 |
 *
 * E o cruzamento na IBTECH, a única empresa que hoje tem as duas pontas: a Meta
 * fecha 31 vendas em 201 classificados (15,4%) e o Google 10 em 54 (18,5%).
 * **O Google traz um terço do volume e converte melhor** — exatamente o tipo de
 * conclusão que este módulo existe para permitir, e que nenhum dos dois
 * gráficos antigos mostrava.
 */

/**
 * De onde o lead veio, com a MESMA precedência do card do Kanban.
 *
 * São duas tabelas com donos diferentes: `TicketReferrals` é escrita pelo
 * webhook da Meta e `TicketOrigins` pelo detector de marcador de texto (a
 * landing do cliente pondo "Olá, vim do Google..." no `wa.me`).
 *
 * **A Meta vence quando há as duas** — ela vem da plataforma, o marcador vem de
 * um texto que o cliente podia ter apagado. Sem essa regra o mesmo atendimento
 * entraria duas vezes no gráfico e o total deixaria de bater com o número de
 * atendimentos.
 *
 * Mora aqui, num lugar só, porque é usada pelo gráfico de campanhas, pelo
 * cartão do resumo, pelo FILTRO de plataforma e agora por este cruzamento.
 * Duas cópias divergiriam, e a divergência apareceria como "filtrei Google e o
 * gráfico mostrou outro número".
 */
export const PLATAFORMA_SQL = (ref: string, org: string): string =>
  `CASE WHEN ${ref}."id" IS NOT NULL THEN 'meta' ELSE ${org}."plataforma" END`;

/**
 * O rótulo da campanha.
 *
 * Para a Meta é a PRIMEIRA LINHA do corpo do anúncio, e não o `headline`.
 * Medido em 2026-08-19: dos 296 referrals da IBTECH, **229 têm headline "Saiba
 * Mais!"** — o rótulo do botão, não o nome do anúncio.
 *
 * `chr(10)` e não um escape de barra invertida: função, sem nada para
 * atravessar o template literal e o driver — as duas armadilhas de SQL cru que
 * já custaram um deploy neste projeto.
 */
export const ROTULO_SQL = (ref: string, org: string): string =>
  `CASE WHEN ${ref}."id" IS NOT NULL
        THEN coalesce(
               NULLIF(btrim(split_part(btrim(${ref}."body"), chr(10), 1)), ''),
               NULLIF(${ref}."headline", ''),
               ${ref}."sourceId")
        ELSE coalesce(NULLIF(${org}."campanha", ''), ${org}."plataforma")
   END`;

/**
 * Uma linha por atendimento QUE VEIO DE ORIGEM CONHECIDA, já com plataforma,
 * campanha e o resultado do motivo resolvidos.
 *
 * **É uma CTE e não subconsultas nos agregados**, e isso não é estilo. Este
 * relatório já levou 4,3 s por causa de `count(*) FILTER (WHERE <EXISTS
 * correlacionado>)`, que o Postgres executa POR LINHA — três ocorrências
 * custavam 2,5 s sozinhas. Resolvendo uma vez aqui, os agregados abaixo varrem
 * uma tabela de algumas centenas de linhas.
 *
 * `WHERE r."id" IS NOT NULL OR o."id" IS NOT NULL` é o que restringe ao lead de
 * origem conhecida — o resto do relatório já conta o total, e misturar quem
 * chegou digitando o número afundaria toda taxa de anúncio.
 *
 * `resultado` fica **NULO quando não há motivo**, em vez de cair no padrão
 * `neutro`: "ninguém preencheu o motivo" e "o motivo não é oportunidade de
 * venda" são coisas diferentes, e é a primeira que a cobertura da tela precisa
 * anunciar. Colapsar as duas esconderia que 662 dos 863 fechados da Meta não
 * têm motivo nenhum.
 */
export const origemCte = (base = "filtered"): string => `
    origem AS (
      SELECT f."id",
             f."status",
             f."closeReasonId",
             ${PLATAFORMA_SQL("r", "o")} AS plataforma,
             ${ROTULO_SQL("r", "o")}     AS campanha,
             r."sourceId"                AS "campanhaId",
             coalesce(cr."name", f."closeReason") AS motivo,
             CASE
               WHEN f."closeReasonId" IS NULL AND f."closeReason" IS NULL
                 THEN NULL
               ELSE coalesce(cr."outcome", '${RESULTADO_PADRAO}')
             END AS resultado
        FROM ${base} f
        LEFT JOIN "TicketReferrals"     r  ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins"       o  ON o."ticketId" = f."id"
        LEFT JOIN "TicketCloseReasons"  cr ON cr."id"      = f."closeReasonId"
       WHERE r."id" IS NOT NULL OR o."id" IS NOT NULL
    )`;

/**
 * Os agregados do cruzamento. Entram no SELECT da consulta de agregados e
 * terminam SEM vírgula — quem chama a põe, como os outros `*Select` do módulo.
 *
 * `motivosClassificados` não sai da CTE: é uma contagem do CADASTRO da empresa,
 * e é ela que separa "ninguém fecha por venda" de "ninguém marcou qual motivo é
 * venda". Sem esse número a tela mostraria 0% para quem só não classificou
 * ainda — e 0% se lê como fracasso, não como configuração pendente.
 */
export const fechamentoSelect = (companyId: number): string => `
      (SELECT coalesce(json_agg(fo ORDER BY fo.leads DESC), '[]'::json) FROM (
        SELECT plataforma,
               count(*)                                   AS leads,
               count(*) FILTER (WHERE status = 'closed')  AS fechados,
               count(*) FILTER (WHERE resultado IS NOT NULL) AS "comMotivo",
               count(*) FILTER (WHERE resultado IN ('ganho','perda'))
                 AS classificados,
               count(*) FILTER (WHERE resultado = 'ganho')  AS ganhos,
               count(*) FILTER (WHERE resultado = 'perda')  AS perdas,
               count(*) FILTER (WHERE resultado = 'neutro') AS neutros
          FROM origem GROUP BY 1
      ) fo) AS "originOutcome",
      -- Motivo x plataforma: a repartição que responde POR QUE o lead daquele
      -- canal não fechou. Agrupa pelo VÍNCULO e rotula pelo nome ATUAL, a mesma
      -- regra do gráfico de motivos — agrupar pelo texto racharia a barra a
      -- cada renomeação.
      (SELECT coalesce(json_agg(om ORDER BY om.total DESC), '[]'::json) FROM (
        SELECT plataforma,
               "closeReasonId" AS id,
               motivo          AS nome,
               resultado,
               count(*)        AS total
          FROM origem
         WHERE motivo IS NOT NULL
         GROUP BY 1, 2, 3, 4
      ) om) AS "originCloseReason",
      -- A mesma conta descendo à CAMPANHA. O cartão de cima responde "onde
      -- investir"; esta tabela responde "qual criativo".
      (SELECT coalesce(json_agg(co ORDER BY co.leads DESC), '[]'::json) FROM (
        SELECT plataforma,
               campanha     AS titulo,
               "campanhaId" AS id,
               count(*)                                   AS leads,
               count(*) FILTER (WHERE resultado IN ('ganho','perda'))
                 AS classificados,
               count(*) FILTER (WHERE resultado = 'ganho') AS ganhos
          FROM origem GROUP BY 1, 2, 3
      ) co) AS "campaignOutcome",
      -- O total, para o cartão não somar as plataformas na tela. Somar lá
      -- seria uma QUARTA conta da mesma coisa, e a divergência apareceria como
      -- "o cartão diz 18% e as duas linhas dizem 17% e 21%".
      (SELECT json_build_object(
         'leads',         count(*),
         'fechados',      count(*) FILTER (WHERE status = 'closed'),
         'comMotivo',     count(*) FILTER (WHERE resultado IS NOT NULL),
         'classificados', count(*) FILTER (WHERE resultado IN ('ganho','perda')),
         'ganhos',        count(*) FILTER (WHERE resultado = 'ganho')
       ) FROM origem) AS "originOutcomeTotal",
      (SELECT count(*) FROM "TicketCloseReasons"
        WHERE "companyId" = ${Number(companyId)}
          AND "outcome" <> '${RESULTADO_PADRAO}') AS "motivosClassificados"`;

export interface FechamentoPorPlataforma {
  platform: string;
  leads: number;
  closed: number;
  withReason: number;
  classified: number;
  won: number;
  lost: number;
  neutral: number;
  /** % de ganho sobre os CLASSIFICADOS. `null` quando não há classificado. */
  rate: number | null;
}

/**
 * Traduz as linhas do banco para o formato da tela, já com a taxa pronta.
 *
 * A taxa é calculada AQUI e não no frontend porque ela aparece no cartão, na
 * tabela de campanhas e na dica: três contas separadas divergiriam no
 * arredondamento — "15,4%" num lugar e "15%" no outro, sem nada explicando. É a
 * mesma decisão já tomada na taxa de agendamento.
 */
export const resumirFechamento = (linhas: any): FechamentoPorPlataforma[] =>
  (linhas || []).map((l: any) => {
    const won = toNumber(l.ganhos);
    const classified = toNumber(l.classificados);
    return {
      platform: l.plataforma,
      leads: toNumber(l.leads),
      closed: toNumber(l.fechados),
      withReason: toNumber(l.comMotivo),
      classified,
      won,
      lost: toNumber(l.perdas),
      neutral: toNumber(l.neutros),
      rate: taxaDeFechamento(won, classified)
    };
  });

export const resumirCampanhas = (linhas: any) =>
  (linhas || []).map((l: any) => {
    const won = toNumber(l.ganhos);
    const classified = toNumber(l.classificados);
    return {
      id: l.id,
      platform: l.plataforma,
      title: l.titulo,
      leads: toNumber(l.leads),
      classified,
      won,
      rate: taxaDeFechamento(won, classified)
    };
  });

export const resumirMotivosPorOrigem = (linhas: any) =>
  (linhas || []).map((l: any) => ({
    id: l.id,
    platform: l.plataforma,
    name: l.nome,
    outcome: l.resultado,
    total: toNumber(l.total)
  }));

/**
 * O mesmo cruzamento somado, para o cartão do resumo.
 *
 * Vem do banco em vez de ser somado na tela: a taxa já aparece no cartão, na
 * linha de cada plataforma e na tabela de campanhas, e uma quarta conta
 * divergiria no arredondamento — "18%" no cartão com "16,9% e 20,8%" logo
 * abaixo, sem nada explicando a diferença.
 */
export const resumirFechamentoTotal = (bruto: any) => {
  const t = bruto || {};
  const won = toNumber(t.ganhos);
  const classified = toNumber(t.classificados);
  return {
    leads: toNumber(t.leads),
    closed: toNumber(t.fechados),
    withReason: toNumber(t.comMotivo),
    classified,
    won,
    rate: taxaDeFechamento(won, classified)
  };
};
