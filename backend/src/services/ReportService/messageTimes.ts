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
export const messageTimesCtes = (filteredCte = "filtered"): string => `
    msg AS (
      SELECT m."ticketId",
             min(m."createdAt") FILTER (WHERE NOT m."fromMe") AS first_in,
             min(m."createdAt") FILTER (WHERE m."fromMe")     AS first_out
      FROM "Messages" m
      JOIN ${filteredCte} f ON f."id" = m."ticketId"
      -- Conversa importada de outro sistema é ANEXADA ao atendimento real do
      -- contato, então ela entra aqui com data anterior à criação do ticket e
      -- vence os dois min(). O tempo de resposta passaria a ser o de uma
      -- conversa de meses atrás, carimbada no dia em que o ticket nasceu.
      -- Tickets."importedHistory" não cobre este caso: o ticket é real.
      WHERE NOT m."importedHistory"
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
  resolutionMedian: number | null;
  resolutionSample: number;
}

export const parseMessageTimes = (row: any): MessageTimes => ({
  firstResponseMedian: toMinutes(row?.firstResponseMedian),
  firstResponseSample: toNumber(row?.firstResponseSample),
  resolutionMedian: toMinutes(row?.resolutionMedian),
  resolutionSample: toNumber(row?.resolutionSample)
});
