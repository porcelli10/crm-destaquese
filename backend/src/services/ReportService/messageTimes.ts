/**
 * Tempos de atendimento medidos pela MENSAGEM, não pelo TicketTraking.
 *
 * Por quê: nesta operação quem responde é um agente de IA. O ticket vira
 * "open" sem atendente e quase nunca é fechado, então o TicketTraking fica
 * quase vazio — conferido na produção em 2026-07-30 (empresa 3, 392
 * atendimentos): 2 de 408 trakings tinham `queuedAt` e 14 tinham `finishedAt`.
 * Espera e duração medidas por ali descreviam 3% dos casos e apareciam na tela
 * como "00h 00m".
 *
 * O par primeira-mensagem-do-cliente → primeira-resposta existe em 254 dos 392
 * e mede exatamente o que a IA faz.
 *
 * Este módulo existe para que Relatórios e Dashboard usem a MESMA conta. Duas
 * implementações da mesma métrica divergem, e duas telas do mesmo sistema
 * mostrando tempos médios diferentes é pior do que uma tela só.
 */

/**
 * CTEs de apoio. `filteredCte` é o nome de uma CTE, já definida por quem
 * chama, com pelo menos as colunas `id` e `createdAt` dos tickets em questão.
 */
/*
 * `companyId`: o único índice de Messages é (companyId, ticketId). Sem a
 * empresa no filtro o Postgres lia a tabela INTEIRA para achar as mensagens de
 * uns poucos milhares de tickets — medido em 2026-10-03, com 3,9 milhões de
 * mensagens: 519 ms e 117 mil páginas contra 147 ms pelo índice. O relatório
 * faz essa leitura várias vezes por carga.
 */
const daEmpresa = (alias: string, companyId?: number): string =>
  companyId ? `AND ${alias}."companyId" = ${Number(companyId)}` : "";

export const messageTimesCtes = (
  filteredCte = "filtered",
  companyId?: number
): string => `
    msg AS (
      SELECT m."ticketId",
             min(m."createdAt") FILTER (WHERE NOT m."fromMe") AS first_in,
             min(m."createdAt") FILTER (WHERE m."fromMe")     AS first_out
      FROM "Messages" m
      JOIN ${filteredCte} f ON f."id" = m."ticketId"
      -- Conversa antiga é ANEXADA ao atendimento real do contato, então entra
      -- aqui com data anterior à criação do ticket e vence os dois min(). O
      -- tempo de resposta passa a ser o de uma conversa de meses atrás,
      -- carimbada no dia em que o ticket nasceu.
      --
      -- São DUAS origens e cada uma pede uma proteção:
      --
      -- 1. A importação de CSV de outro CRM marca Messages.importedHistory.
      -- 2. O histórico de 180 dias da Coexistência **não marca** — o
      --    GravarMensagemDoHistorico grava com origin: 'phone' e a coluna
      --    fica false. Só a data separa uma da outra.
      --
      -- Ficou anos com a primeira só, e o estrago foi medido em 2026-08-20:
      -- na Tupã, **104 dos 117** pares contados eram de conversas anteriores à
      -- abertura do ticket — o 25094 abriu em 12/08 e o relatório media duas
      -- mensagens de **19/05**, 85 dias antes, como "1 minuto de resposta".
      -- Conversa velha e já resolvida tem respostas coladas, então a mediana
      -- caía: a Tupã aparecia com 1,0 min (o real é 2,5) e a Loja Conectados
      -- com 2,4 (o real é 7,9). Nove das quinze empresas não tinham nada disso.
      --
      -- m."createdAt" >= f."createdAt" é a mesma guarda que o
      -- GUARDA_DE_ENVIO do canal de resposta já usava — aqui faltava.
      WHERE NOT m."importedHistory"
        AND m."createdAt" >= f."createdAt"
        ${daEmpresa("m", companyId)}
      GROUP BY m."ticketId"
    ),
    resp AS (
      SELECT f."createdAt"::date AS dia,
             EXTRACT(EPOCH FROM (msg.first_out - msg.first_in)) / 60 AS minutos
      FROM ${filteredCte} f
      JOIN msg ON msg."ticketId" = f."id"
      WHERE msg.first_in IS NOT NULL
        AND msg.first_out IS NOT NULL
        AND msg.first_out > msg.first_in
    ),
    trak AS (
      SELECT DISTINCT ON (tt."ticketId") tt."ticketId", tt."finishedAt"
      FROM "TicketTraking" tt
      JOIN ${filteredCte} f ON f."id" = tt."ticketId"
      ORDER BY tt."ticketId", tt."id" DESC
    ),
    resol AS (
      SELECT EXTRACT(EPOCH FROM (trak."finishedAt" - f."createdAt")) / 60 AS minutos
      FROM ${filteredCte} f
      JOIN trak ON trak."ticketId" = f."id"
      WHERE trak."finishedAt" IS NOT NULL
        AND trak."finishedAt" > f."createdAt"
    )`;

/**
 * Colunas para o SELECT. Mediana, não média: um único atendimento de 11 dias
 * levava a média para 4h46 enquanto metade dos clientes era respondida em 12
 * minutos. A amostra vem junto porque uma mediana sobre 5 casos e uma sobre
 * 254 não valem a mesma coisa, e sem o número as duas parecem iguais.
 */
export const messageTimesSelect = (): string => `
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) FROM resp)
        AS "firstResponseMedian",
      (SELECT count(*) FROM resp) AS "firstResponseSample",
      -- Conversa que a LOJA começou (a 1ª mensagem é nossa — eco do celular,
      -- template, campanha): não há pergunta do cliente a responder, e o
      -- atendimento fica fora da mediana de propósito. Sai contado para a
      -- tela dizer por que a amostra é menor que o total: na INFOLAN
      -- (01–08/10/2026) eram 28 de 32 "—", todos nascidos de um eco do app.
      (SELECT count(*) FROM msg
        WHERE msg.first_out IS NOT NULL
          AND (msg.first_in IS NULL OR msg.first_out <= msg.first_in)) AS "startedByUs",
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) FROM resol)
        AS "resolutionMedian",
      (SELECT count(*) FROM resol) AS "resolutionSample"`;

export const toNumber = (value: any): number => Number(value) || 0;

/**
 * NULL do Postgres (nenhuma linha entrou na conta) vira `null`, não 0 —
 * `Number(null)` é 0, e "não há dado" apareceria na tela como "0m", que é um
 * número errado, não um vazio. Foi exatamente esse o bug do Dashboard.
 *
 * Duas casas decimais, não inteiro: a mediana de resposta da IA fica em torno
 * de 0,4 minuto (26 s) nos dias bons, e inteiro transformaria o melhor
 * resultado da operação em "0m". Quem formata é `helpers/reports` no frontend.
 */
export const toMinutes = (value: any): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : null;
};

export interface MessageTimes {
  firstResponseMedian: number | null;
  firstResponseSample: number;
  /** atendimentos cuja 1ª mensagem é nossa — sem 1ª resposta a medir */
  startedByUs: number;
  resolutionMedian: number | null;
  resolutionSample: number;
}

export const parseMessageTimes = (row: any): MessageTimes => ({
  firstResponseMedian: toMinutes(row?.firstResponseMedian),
  firstResponseSample: toNumber(row?.firstResponseSample),
  startedByUs: toNumber(row?.startedByUs),
  resolutionMedian: toMinutes(row?.resolutionMedian),
  resolutionSample: toNumber(row?.resolutionSample)
});
