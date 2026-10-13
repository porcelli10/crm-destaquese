import { TO_TAG_ID_SQL } from "../../helpers/papelDaColuna";
/**
 * "Este atendimento virou um agendamento?" — a régua, num lugar só.
 *
 * Usada pelo cartão do resumo, pelo gráfico mensal, pela coluna da tabela e
 * pelo filtro. Mesma razão de `buildWhere` e `CLASSE_SQL` serem únicos: um
 * resumo que não bate com a lista embaixo dele é pior do que não ter resumo.
 */

/**
 * São DOIS sinais, e a união dos dois é o que responde a pergunta.
 *
 * Medido na produção em 2026-08-20, na base inteira:
 *
 * | têm o campo "Data de agendamento" | 91 |
 * | estão na coluna "Agendado"        | 69 |
 * | têm os dois                       | 60 |
 *
 * A diferença é o desenho todo. O **campo** é escrito pelo agente de IA no
 * instante em que ele agenda, e fica — é um EVENTO. A **etiqueta** é a coluna
 * em que o card está agora, e o `SetTicketKanbanColumnService` a remove quando
 * o card avança: é ESTADO.
 *
 * Contar só pela etiqueta perderia os **31** que agendaram e já foram para
 * "Serviço finalizado"/"Fechado" — justamente os que deram certo — e faria a
 * taxa CAIR conforme a equipe conclui os serviços, que é o oposto do que ela
 * deve mostrar. Contar só pelo campo perderia os **9** que uma pessoa moveu à
 * mão, sem o agente no meio.
 *
 * **Terceiro sinal (09/10/2026): o EVENTO de entrada em "Agendado"**
 * (`TicketEvents` column_changed, a mesma fonte do cartão "no período").
 * Agendamento feito pela equipe à mão que já saiu da coluna (foi para "Não
 * compareceu", "OS Aberta"...) não tem campo nem etiqueta — e a tela mostrava
 * "53 de 47 agendados faltaram". O evento fica para sempre.
 */

/**
 * Os nomes, em minúsculas e sem espaço nas pontas.
 *
 * Regra por NOME, e não por um id configurável — a mesma decisão da aba
 * "Suporte" da lista de atendimentos, que também acha a etiqueta pelo nome.
 * As 14 empresas com quadro montado usam exatamente estes dois nomes (o do
 * campo é o padrão do agente, `CAMPOS_CRM_PADRAO.dataAgendamento`).
 *
 * O preço, e é real: se alguém renomear a coluna para "Consulta marcada", a
 * métrica zera em silêncio. É por isso que a tela mostra a COBERTURA ao lado
 * do número — um zero repentino aparece como zero, não como ausência.
 */
export const NOME_DA_ETIQUETA_DE_AGENDAMENTO = "agendado";
/**
 * A coluna de agendamento por NOME, como a de fechamento: contém "agendad" e
 * não é negativa. A IBTECH (09/10/2026) tem "6 - APROVADO/ AGENDADO" ao lado
 * de "Agendado", e a comparação exata deixava a primeira de fora.
 */
export const NOME_DE_AGENDAMENTO_RE = "agendad";
export const NOME_DE_AGENDAMENTO_NEGADO_RE = "n[ãa]o|sem |cancel|desist";
export const EH_COLUNA_DE_AGENDAMENTO = (expr: string): string =>
  `(lower(btrim(${expr})) ~ '${NOME_DE_AGENDAMENTO_RE}' AND lower(btrim(${expr})) !~ '${NOME_DE_AGENDAMENTO_NEGADO_RE}')`;

/**
 * Sobre um alias de `Tags`: PAPEL declarado ('scheduled') vence; sem papel,
 * vale o nome. Coluna com OUTRO papel declarado (ex.: 'no_show' chamada
 * "Agendado/Não compareceu") não conta.
 */
export const EH_COLUNA_DE_AGENDAMENTO_TAG = (tg: string): string =>
  `(${tg}."papel" = 'scheduled' OR (${tg}."papel" IS NULL AND ${EH_COLUNA_DE_AGENDAMENTO(`${tg}."name"`)}))`;

/** Idem para a coluna de FALTA ("Não compareceu"), papel 'no_show'. */
export const NOME_DE_FALTA_RE = "n[ãa]o compareceu";
export const EH_COLUNA_DE_FALTA_TAG = (tg: string): string =>
  `(${tg}."papel" = 'no_show' OR (${tg}."papel" IS NULL AND lower(btrim(${tg}."name")) ~ '${NOME_DE_FALTA_RE}'))`;

/**
 * Sobre um alias de `TicketEvents` (column_changed): a coluna de destino é
 * de agendamento? Junta com `Tags` pelo `toTagId` do payload para ler o papel;
 * se a coluna já não existe (apagada), cai no nome fotografado no evento.
 */
export const EH_EVENTO_DE_AGENDAMENTO = (te: string): string =>
  // Devolve ENTRE PARÊNTESES: tem um OR dentro, e colado num `AND ...` sem
  // eles o OR escapava do filtro de data (09/10/2026: "119 agendamentos na
  // semana" onde eram 45).
  `(EXISTS (
      SELECT 1 FROM "Tags" tgev
       WHERE tgev."id" = ${TO_TAG_ID_SQL(te)} AND ${EH_COLUNA_DE_AGENDAMENTO_TAG("tgev")}
    ) OR (NOT EXISTS (SELECT 1 FROM "Tags" tgev2 WHERE tgev2."id" = ${TO_TAG_ID_SQL(te)})
          AND ${EH_COLUNA_DE_AGENDAMENTO(`${te}."payload"->>'toTagName'`)}))`;

export const EH_EVENTO_DE_FALTA = (te: string): string =>
  `(EXISTS (
      SELECT 1 FROM "Tags" tgev
       WHERE tgev."id" = ${TO_TAG_ID_SQL(te)} AND ${EH_COLUNA_DE_FALTA_TAG("tgev")}
    ) OR (NOT EXISTS (SELECT 1 FROM "Tags" tgev2 WHERE tgev2."id" = ${TO_TAG_ID_SQL(te)})
          AND lower(btrim(${te}."payload"->>'toTagName')) ~ '${NOME_DE_FALTA_RE}'))`;
/**
 * "VAI SEM AGENDAR" (13/10/2026): coluna para onde o agente move quem disse que
 * vai à loja sem marcar horário. Pelo NOME (criada igual em todos os quadros);
 * coluna apagada cai no nome fotografado no evento.
 */
export const NOME_VAI_SEM_AGENDAR_RE = "vai sem agendar";
export const EH_EVENTO_DE_VAI_SEM_AGENDAR = (te: string): string =>
  `(EXISTS (
      SELECT 1 FROM "Tags" tgev
       WHERE tgev."id" = ${TO_TAG_ID_SQL(te)} AND lower(btrim(tgev."name")) ~ '${NOME_VAI_SEM_AGENDAR_RE}'
    ) OR (NOT EXISTS (SELECT 1 FROM "Tags" tgev2 WHERE tgev2."id" = ${TO_TAG_ID_SQL(te)})
          AND lower(btrim(${te}."payload"->>'toTagName')) ~ '${NOME_VAI_SEM_AGENDAR_RE}'))`;

/**
 * "Não compareceu" NÃO é sinal de agendamento (revertido em 09/10/2026, no
 * mesmo dia): na IBTECH a equipe move para lá quem SUMIU — 49 dos 53 cards
 * vieram de "EM ATENDIMENTO" ou de coluna nenhuma, só 3 tinham agendamento.
 * Contar a falta como agendamento dobrava os agendados (52 → 104) e inventava
 * um no-show de 51%. O no-show do funil só olha quem agendou de fato.
 */
export const NOME_DA_ETIQUETA_DE_FALTA_RE = "n[ãa]o compareceu";
export const NOME_DO_CAMPO_DE_AGENDAMENTO = "data de agendamento";

/**
 * Quando os dois sinais passaram a existir na base.
 *
 * Medido: a primeira linha do campo é de 2026-07-21 e a primeira etiqueta de
 * 2026-07-23; junho inteiro tem ZERO. Sem esta data escrita ao lado do
 * gráfico, julho→agosto se leria como uma explosão de agendamentos que é só o
 * começo da coleta — a mesma armadilha que a cobertura do gráfico de motivos
 * de finalização evita.
 */
export const INICIO_DA_METRICA = "2026-07-21";

/**
 * A condição SQL. `alias` é como a tabela de tickets se chama em quem chama.
 *
 * `EXISTS` e não `JOIN`: com JOIN, um atendimento que tem o campo E a etiqueta
 * apareceria duas vezes e o `count(*)` contaria 2 — o total do cartão passaria
 * do total de atendimentos, que é o defeito mais visível que esta métrica
 * poderia ter.
 *
 * `lower(btrim(...))` dos dois lados porque a comparação é a mesma que a aba
 * Suporte faz: maiúscula e espaço não contam. Acento conta, e nenhum dos dois
 * nomes tem acento.
 */
export const AGENDOU_SQL = (alias = "Ticket"): string => {
  const t = `"${alias}"`;
  return `(
    EXISTS (
      SELECT 1 FROM "TicketCustomFields" cfag
       WHERE cfag."ticketId" = ${t}."id"
         AND lower(btrim(cfag."name")) = '${NOME_DO_CAMPO_DE_AGENDAMENTO}'
    )
    OR EXISTS (
      SELECT 1 FROM "TicketTags" ttag
        JOIN "Tags" tgag ON tgag."id" = ttag."tagId"
       WHERE ttag."ticketId" = ${t}."id"
         AND ${EH_COLUNA_DE_AGENDAMENTO_TAG("tgag")}
    )
    OR EXISTS (
      SELECT 1 FROM "TicketEvents" evag
       WHERE evag."ticketId" = ${t}."id"
         AND evag."type" = 'column_changed'
         AND (${EH_EVENTO_DE_AGENDAMENTO("evag")})
    )
  )`;
};

/** Os valores que o filtro da tela aceita. */
export type FiltroDeAgendamento = "yes" | "no";

export const toFiltroDeAgendamento = (
  value: any
): FiltroDeAgendamento | null => {
  const v = String(value ?? "").toLowerCase();
  return v === "yes" || v === "no" ? (v as FiltroDeAgendamento) : null;
};

/** A condição do filtro, sobre a MESMA expressão do cartão. */
export const condicaoDeAgendamento = (
  filtro: FiltroDeAgendamento,
  alias = "Ticket"
): string =>
  filtro === "yes" ? AGENDOU_SQL(alias) : `NOT ${AGENDOU_SQL(alias)}`;

/**
 * A taxa, em porcentagem com uma casa.
 *
 * Sem atendimento no período devolve `null`, nunca `0`: "nenhum agendamento
 * em zero conversas" e "nenhum agendamento em 500 conversas" são coisas
 * diferentes, e um `0%` no lugar do primeiro afirmaria um fracasso que não
 * aconteceu. Mesma régua do `Number(null)` dos tempos de resposta.
 */
export const taxaDeAgendamento = (
  agendaram: number,
  total: number
): number | null => {
  if (!total || total <= 0) return null;
  return Math.round((agendaram / total) * 1000) / 10;
};

/**
 * A variação entre duas taxas, em PONTOS PERCENTUAIS.
 *
 * Pontos, e não variação relativa: de 4% para 8% a relativa diria "+100%", o
 * que num número que já é percentual se lê como se a taxa tivesse virado 100%.
 * "+4,0 p.p." não tem essa leitura.
 *
 * `null` quando falta um dos lados — período anterior sem atendimento nenhum
 * não é "caiu", é "não dá para comparar".
 */
export const variacaoEmPontos = (
  atual: number | null,
  anterior: number | null
): number | null => {
  if (atual === null || anterior === null) return null;
  return Math.round((atual - anterior) * 10) / 10;
};

/**
 * Dá para confiar na comparação com o período anterior?
 *
 * Só quando o período anterior INTEIRO já tinha coleta. Medido no dia em que
 * isto subiu: a Ótica Ipês em agosto compara com julho, e julho tem **10 dias**
 * de coleta (a métrica começa em 21/07) contra 31 de agosto. O cartão mostrava
 * "-4,1 p.p." — um número que só existe porque o mês anterior está pela metade,
 * e que se lê como "os agendamentos caíram".
 *
 * Número que não dá para confiar é pior do que número nenhum: o gráfico já
 * mostra a série e a cobertura, e o cartão passa a dizer por que não compara.
 *
 * Comparação de string funciona porque as duas datas são ISO (YYYY-MM-DD).
 */
export const comparacaoEhConfiavel = (inicioDoPeriodoAnterior: string): boolean =>
  String(inicioDoPeriodoAnterior || "") >= INICIO_DA_METRICA;

/**
 * "Agendou?" resolvido UMA vez por ticket, para o cartão e o gráfico.
 *
 * `AGENDOU_SQL` é correlacionado. No `WHERE` de um `count(*)` simples o
 * Postgres transforma os EXISTS em semi-join e fica barato — mas dentro de
 * `count(*) FILTER (...)` com `GROUP BY`, não consegue: executa as duas
 * subconsultas POR LINHA. Medido na IBTECH (1.290 atendimentos): o gráfico
 * mensal sozinho custava **1.231 ms**, o item mais caro do relatório inteiro.
 *
 * Aqui os dois sinais viram um LEFT JOIN cada, sobre listas já reduzidas a
 * `DISTINCT ticketId` — uma passada em cada tabela, e o resultado serve os dois
 * lugares. `AGENDOU_SQL` continua existindo para o FILTRO e para a consulta por
 * linha da tabela, onde é uma expressão sobre 30 ids e o custo não aparece.
 */
export const agendamentoCte = (filteredCte = "filtered"): string => `
    agend AS (
      SELECT f."id" AS "ticketId", f."createdAt",
             (cfag."ticketId" IS NOT NULL OR ttag."ticketId" IS NOT NULL OR evag."ticketId" IS NOT NULL) AS "agendou"
      FROM ${filteredCte} f
      LEFT JOIN (
        SELECT DISTINCT "ticketId" FROM "TicketCustomFields"
         WHERE lower(btrim("name")) = '${NOME_DO_CAMPO_DE_AGENDAMENTO}'
      ) cfag ON cfag."ticketId" = f."id"
      LEFT JOIN (
        SELECT DISTINCT tt."ticketId" FROM "TicketTags" tt
          JOIN "Tags" tg ON tg."id" = tt."tagId"
         WHERE ${EH_COLUNA_DE_AGENDAMENTO_TAG("tg")}
      ) ttag ON ttag."ticketId" = f."id"
      LEFT JOIN (
        SELECT DISTINCT te."ticketId" FROM "TicketEvents" te
         WHERE te."type" = 'column_changed'
           AND (${EH_EVENTO_DE_AGENDAMENTO("te")})
      ) evag ON evag."ticketId" = f."id"
    )`;

/** O cartão e o gráfico mensal, lidos da CTE. Ver `agendamentoCte`. */
export const agendamentoSelect = (): string => `
      (SELECT count(*) FROM agend WHERE "agendou") AS "scheduled",
      (SELECT coalesce(json_agg(ms ORDER BY ms.mes), '[]'::json) FROM (
        SELECT to_char(date_trunc('month', a."createdAt"), 'YYYY-MM') AS mes,
               count(*) AS atendimentos,
               count(*) FILTER (WHERE a."agendou") AS agendaram
        FROM agend a GROUP BY 1
      ) ms) AS "monthlyScheduled",`;
