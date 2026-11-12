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
/**
 * A ORIGEM DITA À MÃO no card (`Tickets.leadSource`, 2026-09-25) vence a prova
 * — é a regra do card ("o dito à mão vence tudo e nunca é sobrescrito por
 * automatismo") e, até 2026-09-29, só a TELA a seguia: o relatório a ignorava,
 * e o lead que a loja marcou como "Indicação" ou "Fachada" aparecia como sem
 * origem, com a taxa por canal calculada sem ele.
 *
 * Com UMA exceção, que não é contradição: quando a pessoa DIZ o mesmo que a
 * prova. Marcar "Instagram" num lead que clicou num anúncio da Meta, ou
 * "Google" num que veio pela landing do Google, é confirmar — e trocar a linha
 * "anúncio X" por "Instagram" apagaria a campanha que a pessoa só confirmou.
 * Aí fica a prova, com o detalhe que só ela tem.
 *
 * `coalesce(..., false)`: sem prova nenhuma o `=` dá NULO, e `NOT NULO` é
 * NULO — o CASE leria como falso e a origem manual sumiria justo no caso em que
 * ela é a única informação.
 */
export const MANUAL_VENCE_SQL = (tk: string, ref: string, org: string): string =>
  `(${tk}."leadSource" IS NOT NULL AND NOT coalesce(
     (${tk}."leadSource" IN ('instagram','facebook') AND ${ref}."id" IS NOT NULL)
     OR ${tk}."leadSource" = ${org}."plataforma", false))`;

/** O atendimento tem ALGUMA origem conhecida — prova ou dito à mão. */
export const TEM_ORIGEM_SQL = (tk: string, ref: string, org: string): string =>
  `(${ref}."id" IS NOT NULL OR ${org}."id" IS NOT NULL OR ${tk}."leadSource" IS NOT NULL)`;

export const PLATAFORMA_SQL = (tk: string, ref: string, org: string): string =>
  `CASE WHEN ${MANUAL_VENCE_SQL(tk, ref, org)} THEN ${tk}."leadSource"
        WHEN ${ref}."id" IS NOT NULL THEN 'meta'
        ELSE ${org}."plataforma" END`;

/**
 * O rótulo de quem veio pela origem manual: o nome em português, marcado como
 * informado no card — na tabela de campanhas ele divide espaço com anúncios de
 * verdade, e "Indicação" sozinho pareceria o nome de uma campanha.
 * Os rótulos espelham `frontend/src/helpers/origemDoLeadManual.js`.
 */
const ROTULO_MANUAL_SQL = (tk: string): string =>
  `(CASE ${tk}."leadSource"
      WHEN 'instagram'  THEN 'Instagram'
      WHEN 'facebook'   THEN 'Facebook'
      WHEN 'whatsapp'   THEN 'WhatsApp'
      WHEN 'indicacao'  THEN 'Indicação'
      WHEN 'prospeccao' THEN 'Prospecção / lista'
      WHEN 'google'     THEN 'Google'
      WHEN 'site'       THEN 'Site'
      WHEN 'fachada'    THEN 'Fachada'
      WHEN 'outro'      THEN 'Outro'
      ELSE ${tk}."leadSource" END) || ' (informado no card)'`;

/** O id do anúncio da Meta — nulo quando a origem manual venceu a prova. */
export const ANUNCIO_ID_SQL = (tk: string, ref: string, org: string): string =>
  `CASE WHEN ${MANUAL_VENCE_SQL(tk, ref, org)} THEN NULL ELSE ${ref}."sourceId" END`;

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
export const ROTULO_SQL = (tk: string, ref: string, org: string): string =>
  `CASE WHEN ${MANUAL_VENCE_SQL(tk, ref, org)} THEN ${ROTULO_MANUAL_SQL(tk)}
        WHEN ${ref}."id" IS NOT NULL
        THEN coalesce(
               NULLIF(btrim(split_part(btrim(${ref}."body"), chr(10), 1)), ''),
               NULLIF(${ref}."headline", ''),
               ${ref}."sourceId")
        ELSE coalesce(NULLIF(${org}."campanha", ''), ${org}."plataforma")
   END`;

/**
 * O DESFECHO do atendimento: `ganho`, `perda`, `neutro`, ou NULO quando não há
 * motivo registrado.
 *
 * É a régua do cruzamento, escrita UMA vez e usada em três lugares: a CTE dos
 * agregados, o filtro "Resultado" da tela e a coluna por linha da tabela. Com
 * três cópias, o cartão diria "31 ganhos" e o filtro devolveria outra lista —
 * a contradição que esta tela não pode produzir.
 *
 * `f` é o alias da tabela de tickets; `cr` o do motivo já juntado por
 * `LEFT JOIN "TicketCloseReasons" cr ON cr."id" = f."closeReasonId"`.
 */
export const RESULTADO_SQL = (f: string, cr: string): string =>
  `CASE
     WHEN ${f}."closeReasonId" IS NULL AND ${f}."closeReason" IS NULL
       THEN NULL
     ELSE coalesce(${cr}."outcome", '${RESULTADO_PADRAO}')
   END`;

/**
 * O que o filtro "Resultado" aceita. Lista FECHADA, porque o valor entra em
 * SQL cru — mesma régua dos status e das plataformas.
 *
 * `sem_motivo` é o quarto valor, e existe porque a pergunta "quais fecharam?"
 * tem uma resposta escondida: o atendimento FINALIZADO sem motivo não é ganho
 * nem perda, e sem este filtro ninguém acharia os 662 da Meta que a cobertura
 * anuncia — são eles que fazem a taxa falar de um quinto dos casos.
 */
export const FILTROS_DE_RESULTADO = [
  "ganho",
  "perda",
  "neutro",
  "sem_motivo"
] as const;

export type FiltroDeResultado = typeof FILTROS_DE_RESULTADO[number];

export const toFiltroDeResultado = (valor: any): FiltroDeResultado | null =>
  typeof valor === "string" &&
  FILTROS_DE_RESULTADO.includes(valor as FiltroDeResultado)
    ? (valor as FiltroDeResultado)
    : null;

/**
 * A condição do filtro "Resultado", sobre o alias de tickets de quem chama.
 *
 * Subconsulta com a MESMA expressão da CTE, no formato do filtro de
 * plataforma logo ao lado: o join com o motivo acontece lá dentro, e o `where`
 * de fora continua sendo só sobre `Tickets`.
 *
 * `sem_motivo` exige `status = 'closed'`: um atendimento aberto também não tem
 * motivo, e sem a guarda o filtro devolveria a fila inteira como se fosse
 * "finalizado sem dizer por quê".
 */
export const condicaoDeResultado = (
  valor: FiltroDeResultado,
  alias = "Ticket"
): string => {
  const t = `"${alias}"`;
  const resultado = RESULTADO_SQL("f2", "cr2");
  const teste =
    valor === "sem_motivo"
      ? `f2."status" = 'closed' AND ${resultado} IS NULL`
      : `${resultado} = '${valor}'`;
  return `${t}."id" IN (
         SELECT f2."id" FROM "Tickets" f2
           LEFT JOIN "TicketCloseReasons" cr2 ON cr2."id" = f2."closeReasonId"
          WHERE ${teste}
       )`;
};

/**
 * Um texto vindo do usuário, como literal SQL — sem aspas, sem escape.
 *
 * O nome da campanha é texto LIVRE: a primeira linha de um anúncio da Meta
 * traz aspas, emoji, dois-pontos e o que mais o anunciante escreveu. Escapá-lo
 * dobrando a aspa funcionaria hoje, mas um `:` dentro dele vira um parâmetro
 * nomeado no dia em que alguém passar `replacements` a esta consulta — é a
 * quebra do `[[:space:]]` que já derrubou a tela de Origem dos leads. Em hex
 * não há caractere especial possível, e o teste afirma que o texto original
 * NÃO chega ao driver.
 */
export const literalDeTexto = (texto: string): string =>
  `convert_from(decode('${Buffer.from(texto, "utf8").toString(
    "hex"
  )}', 'hex'), 'UTF8')`;

/** Teto de campanhas num filtro: acima disso é a lista inteira, não um recorte. */
export const MAX_CAMPANHAS_NO_FILTRO = 50;

/**
 * Nomes de campanha vindos da query string (string, array, lixo). Só texto
 * não vazio entra, aparado, sem repetição e com teto.
 */
export const toCampanhas = (value: any): string[] => {
  if (value === undefined || value === null || value === "") return [];
  const lista = Array.isArray(value) ? value : [value];
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const item of lista) {
    if (typeof item !== "string") continue;
    const nome = item.trim();
    if (!nome || vistos.has(nome)) continue;
    vistos.add(nome);
    saida.push(nome);
    if (saida.length >= MAX_CAMPANHAS_NO_FILTRO) break;
  }
  return saida;
};

/**
 * A condição do filtro por CAMPANHA: o atendimento cujo rótulo de origem — a
 * MESMA expressão que agrupa a tabela "Fechamento por campanha" — é um dos
 * escolhidos.
 *
 * Pelo rótulo e não pelo id, de propósito: o id só existe na Meta
 * (`sourceId`), e cinco anúncios da IBTECH compartilham a mesma primeira
 * linha — quem escolhe "ECONOMIZE NO REPARO..." no filtro quer os cinco, que
 * é exatamente o que a tabela mostra somado. No Google o rótulo É o nome que
 * a pessoa deu à campanha.
 */
export const condicaoDeCampanha = (
  campanhas: string[],
  alias = "Ticket"
): string => {
  const t = `"${alias}"`;
  const lista = campanhas.map(literalDeTexto).join(", ");
  return `${t}."id" IN (
         SELECT t3."id" FROM "Tickets" t3
           LEFT JOIN "TicketReferrals" r3 ON r3."ticketId" = t3."id"
           LEFT JOIN "TicketOrigins"  o3 ON o3."ticketId" = t3."id"
          WHERE ${TEM_ORIGEM_SQL("t3", "r3", "o3")}
            AND ${ROTULO_SQL("t3", "r3", "o3")} IN (${lista})
       )`;
};

/**
 * Origem e desfecho de CADA atendimento de uma página, para as colunas da
 * tabela. Consulta à parte por ids (30 a 100 por página), pelo mesmo motivo da
 * de agendamento: um `literal` nos `attributes` do `findAll` é o que já quebrou
 * a listagem com "column Ticket.contactId does not exist".
 *
 * As três expressões são as MESMAS dos cartões, da tabela de campanhas e dos
 * filtros. Plataforma e campanha vêm NULAS quando o lead não tem origem
 * conhecida — não é "outra origem", é ausência de origem.
 */
/**
 * Filtro por PÁGINA do site (`TicketOrigins.pagina`). Mesma régua da lista de
 * campanhas: texto livre vindo da URL, então entra no SQL em HEX
 * (`literalDeTexto`) — um `:` cru viraria replacement do Sequelize.
 */
export const toPaginas = toCampanhas;

export const condicaoDePagina = (paginas: string[], alias = "Ticket"): string => {
  const t = `"${alias}"`;
  const lista = paginas.map(literalDeTexto).join(", ");
  return `${t}."id" IN (
         SELECT o4."ticketId" FROM "TicketOrigins" o4
          WHERE o4."pagina" IN (${lista})
       )`;
};

export const origemPorTicketSql = (ids: number[]): string => `
  SELECT f."id",
         CASE WHEN ${TEM_ORIGEM_SQL("f", "r", "o")}
              THEN ${PLATAFORMA_SQL("f", "r", "o")} END AS plataforma,
         CASE WHEN ${TEM_ORIGEM_SQL("f", "r", "o")}
              THEN ${ROTULO_SQL("f", "r", "o")} END AS campanha,
         ${RESULTADO_SQL("f", "cr")} AS resultado
    FROM "Tickets" f
    LEFT JOIN "TicketReferrals"    r  ON r."ticketId" = f."id"
    LEFT JOIN "TicketOrigins"      o  ON o."ticketId" = f."id"
    LEFT JOIN "TicketCloseReasons" cr ON cr."id"      = f."closeReasonId"
   WHERE f."id" IN (${ids.map(id => Number(id)).join(",")})`;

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
 * `TEM_ORIGEM_SQL` (prova ou dito à mão) é o que restringe ao lead de
 * origem conhecida — o resto do relatório já conta o total, e misturar quem
 * chegou digitando o número afundaria toda taxa de anúncio.
 *
 * `resultado` fica **NULO quando não há motivo**, em vez de cair no padrão
 * `neutro`: "ninguém preencheu o motivo" e "o motivo não é oportunidade de
 * venda" são coisas diferentes, e é a primeira que a cobertura da tela precisa
 * anunciar. Colapsar as duas esconderia que 662 dos 863 fechados da Meta não
 * têm motivo nenhum.
 */
/**
 * As colunas de fechamento do funil DO CARD: `Pipeline.closedTagId` (a régua da
 * conversão da Meta e de "Vendas") MAIS toda coluna do quadro cujo nome diz
 * fechamento — "Fechado", "Serviço finalizado", "Ganho", "Vendido",
 * "Concluído", "Trade-in - Finalizado". É um CONJUNTO, não uma coluna: o funil
 * padrão tem "Serviço finalizado" E "Fechado", e a equipe para em qualquer das
 * duas (Fábio, 2026-10-08: "fecharam e não foram arrastados para Fechado,
 * ficaram em Serviço finalizado"). Nome que nega ("Não fechado", "Fechado Sem
 * sucesso", "Perdido", "Cancelado") fica de fora. O Cristian (2026-10-08)
 * arrastava 11 cards por semana para "Fechado" sem marcar a coluna nem
 * classificar motivo: o cartão dizia "—" e o relatório do Rafael "0 ganhos".
 */
export const NOME_DE_FECHAMENTO_RE = "(fechad|finaliz|conclu|ganh|vendid)";
export const NOME_NEGADO_RE = "(n[ãa]o|sem sucesso|perd|cancel|desist)";
export const COLUNAS_DE_FECHAMENTO_SQL = (f: string, companyId: number): string =>
  `(SELECT p."closedTagId" WHERE p."closedTagId" IS NOT NULL
    UNION
    SELECT tg."id" FROM "Tags" tg
     WHERE tg."companyId" = ${Number(companyId)}
       AND tg."kanban" = 1
       AND tg."pipelineId" = p."id"
       AND ${EH_COLUNA_DE_FECHAMENTO("tg", "p")})`;

/**
 * "Esta coluna é de fechamento?" — UMA implementação (09/10/2026), sobre um
 * alias de `Tags` e um de `Pipelines`: marcada no funil (`closedTagId`), OU
 * papel 'closed' declarado na tela do Kanban, OU nome que diz fechamento. O
 * papel vem antes do nome: "8 - PRONTO/ AGUARDANDO PAGAMENTO" é venda na
 * IBTECH e nenhum regex adivinharia. Papel 'lost' NUNCA é fechamento, mesmo
 * que o nome diga "fechado" ("fechado sem venda").
 */
export const EH_COLUNA_DE_FECHAMENTO = (tg: string, pt: string): string =>
  `(${tg}."papel" IS DISTINCT FROM 'lost'
    AND (${tg}."id" = ${pt}."closedTagId"
         OR ${tg}."papel" = 'closed'
         OR (${tg}."papel" IS NULL
             AND lower(btrim(${tg}."name")) ~ '${NOME_DE_FECHAMENTO_RE}'
             AND lower(btrim(${tg}."name")) !~ '${NOME_NEGADO_RE}')))`;
/** Nome antigo (uma coluna só); hoje devolve o conjunto. */
export const COLUNA_DE_FECHAMENTO_SQL = COLUNAS_DE_FECHAMENTO_SQL;

/**
 * O resultado FINAL do atendimento: o motivo classificado manda; sem ele (ou
 * com motivo neutro), card na coluna de fechamento é GANHO. Mover o card para
 * "Fechado" é o que a equipe FAZ ao fechar negócio, e era o único sinal que
 * nenhuma taxa lia. Motivo "perda" explícito continua perda mesmo na coluna.
 */
export const RESULTADO_FINAL_SQL = (f: string, cr: string, fc: string): string =>
  `CASE
     WHEN ${RESULTADO_SQL(f, cr)} IN ('ganho','perda') THEN ${RESULTADO_SQL(f, cr)}
     WHEN ${fc}."ticketId" IS NOT NULL THEN 'ganho'
     ELSE ${RESULTADO_SQL(f, cr)}
   END`;

export const origemCte = (base = "filtered", companyId = 0): string => `
    origem AS (
      SELECT f."id",
             f."status",
             f."closeReasonId",
             ${PLATAFORMA_SQL("f", "r", "o")} AS plataforma,
             ${ROTULO_SQL("f", "r", "o")}     AS campanha,
             ${ANUNCIO_ID_SQL("f", "r", "o")} AS "campanhaId",
             -- A página do site do clique (ver paginaDoClique). Nula quando a
             -- origem veio da frase do wa.me, que não diz de qual página foi.
             o."pagina" AS pagina,
             coalesce(cr."name", f."closeReason") AS motivo,
             ${RESULTADO_FINAL_SQL("f", "cr", "fc")} AS resultado,
             (fc."ticketId" IS NOT NULL) AS "naColunaDeFechamento",
             -- O valor do card, para a RECEITA por origem (12/11/2026, assistente
             -- do gestor: "quanto vendi do que veio da Meta?" → retorno do anúncio).
             coalesce(f."value", 0) AS valor,
             -- "Dos que vieram do anúncio, quantos AGENDARAM?" — a pergunta
             -- anterior à do fechamento. Lê a CTE \`agend\` (a mesma régua do
             -- cartão de agendamento), que precisa vir ANTES desta na consulta.
             coalesce(ag."agendou", false) AS agendou,
             (fc."ticketId" IS NOT NULL AND ${RESULTADO_SQL("f", "cr")} IS DISTINCT FROM 'ganho'
                AND ${RESULTADO_SQL("f", "cr")} IS DISTINCT FROM 'perda') AS "ganhoPelaColuna"
        FROM ${base} f
        LEFT JOIN "TicketReferrals"     r  ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins"       o  ON o."ticketId" = f."id"
        LEFT JOIN "TicketCloseReasons"  cr ON cr."id"      = f."closeReasonId"
        LEFT JOIN agend                 ag ON ag."ticketId" = f."id"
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
       WHERE ${TEM_ORIGEM_SQL("f", "r", "o")}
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
               count(*) FILTER (WHERE resultado = 'neutro') AS neutros,
               count(*) FILTER (WHERE agendou)              AS agendados,
               -- Receita = a régua de VENDA do resumo (vendas.ts): valor > 0 E o
               -- card na coluna de fechamento — a mesma que manda o Purchase à
               -- Meta. Valor estimado de card aberto não é venda.
               count(*) FILTER (WHERE "naColunaDeFechamento" AND valor > 0) AS "vendasComValor",
               coalesce(sum(valor) FILTER (WHERE "naColunaDeFechamento" AND valor > 0), 0) AS receita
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
               count(*) FILTER (WHERE resultado = 'ganho') AS ganhos,
               count(*) FILTER (WHERE agendou)             AS agendados
          FROM origem GROUP BY 1, 2, 3
      ) co) AS "campaignOutcome",
      -- A mesma conta por PÁGINA do site. Pedido da IBTECH (2026-10-21): as
      -- landings /iphones, /notebook e /campanha mandam a MESMA frase, e só o
      -- clique registrado sabe de qual delas o lead saiu. "semPagina" é o
      -- resto das origens, para a tela dizer quanto a separação cobre.
      (SELECT coalesce(json_agg(pg ORDER BY pg.leads DESC), '[]'::json) FROM (
        SELECT pagina,
               plataforma,
               count(*)                                   AS leads,
               count(*) FILTER (WHERE resultado IN ('ganho','perda'))
                 AS classificados,
               count(*) FILTER (WHERE resultado = 'ganho') AS ganhos,
               count(*) FILTER (WHERE resultado = 'perda') AS perdas,
               count(*) FILTER (WHERE agendou)             AS agendados
          FROM origem WHERE pagina IS NOT NULL GROUP BY 1, 2
      ) pg) AS "pageOutcome",
      (SELECT count(*) FROM origem WHERE pagina IS NULL) AS "semPagina",
      -- O total, para o cartão não somar as plataformas na tela. Somar lá
      -- seria uma QUARTA conta da mesma coisa, e a divergência apareceria como
      -- "o cartão diz 18% e as duas linhas dizem 17% e 21%".
      (SELECT json_build_object(
         'leads',         count(*),
         'fechados',      count(*) FILTER (WHERE status = 'closed'),
         'comMotivo',     count(*) FILTER (WHERE resultado IS NOT NULL),
         'classificados', count(*) FILTER (WHERE resultado IN ('ganho','perda')),
         'ganhos',        count(*) FILTER (WHERE resultado = 'ganho'),
         'ganhosPelaColuna', count(*) FILTER (WHERE "ganhoPelaColuna"),
         'agendados',     count(*) FILTER (WHERE agendou),
         'naColunaDeFechamento', count(*) FILTER (WHERE "naColunaDeFechamento")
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
  /** Quantos desses leads AGENDARAM (régua do cartão de agendamento). */
  scheduled: number;
  /** % de agendamento sobre os LEADS da origem. `null` sem lead. */
  scheduledRate: number | null;
  /** Vendas com valor (card na coluna de fechamento, valor > 0) — régua de vendas.ts. */
  salesWithValue: number;
  /** Soma do valor dessas vendas, em R$. */
  revenue: number;
}

/** Taxa de agendamento por origem: agendados ÷ leads, 1 casa. `null` sem lead. */
export const taxaDeAgendamentoPorOrigem = (agendados: number, leads: number): number | null =>
  leads > 0 ? Math.round((agendados / leads) * 1000) / 10 : null;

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
      rate: taxaDeFechamento(won, classified),
      scheduled: toNumber(l.agendados),
      scheduledRate: taxaDeAgendamentoPorOrigem(toNumber(l.agendados), toNumber(l.leads)),
      salesWithValue: toNumber(l.vendasComValor),
      revenue: Math.round(toNumber(l.receita) * 100) / 100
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
      rate: taxaDeFechamento(won, classified),
      scheduled: toNumber(l.agendados),
      scheduledRate: taxaDeAgendamentoPorOrigem(toNumber(l.agendados), toNumber(l.leads))
    };
  });

/** Uma linha por página do site, para a tabela "Leads por página do site". */
export const resumirPaginas = (linhas: any) =>
  (linhas || []).map((l: any) => {
    const won = toNumber(l.ganhos);
    const classified = toNumber(l.classificados);
    return {
      page: l.pagina,
      platform: l.plataforma,
      leads: toNumber(l.leads),
      classified,
      won,
      lost: toNumber(l.perdas),
      rate: taxaDeFechamento(won, classified),
      scheduled: toNumber(l.agendados),
      scheduledRate: taxaDeAgendamentoPorOrigem(toNumber(l.agendados), toNumber(l.leads))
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
    /** ganhos que vieram só da coluna de fechamento (sem motivo classificado) */
    wonByColumn: toNumber(t.ganhosPelaColuna),
    inClosingColumn: toNumber(t.naColunaDeFechamento),
    rate: taxaDeFechamento(won, classified),
    scheduled: toNumber(t.agendados),
    scheduledRate: taxaDeAgendamentoPorOrigem(toNumber(t.agendados), toNumber(t.leads))
  };
};
