import { QueryTypes } from "sequelize";
import { EH_COLUNA_DE_FECHAMENTO } from "../services/ReportService/fechamentoPorOrigem";
import { EH_COLUNA_DE_AGENDAMENTO_TAG } from "../services/ReportService/agendamento";

/**
 * "O card está HOJE numa coluna de fechamento / de agendamento?" — com a MESMA
 * régua do relatório (10/10/2026): coluna marcada no funil, papel declarado na
 * tela do Kanban ou nome ("Fechado", "Serviço finalizado", "Agendado").
 *
 * Antes a conversão da Meta/Google só olhava `Pipelines.closedTagId`, que só 3
 * empresas tinham marcado: o card ia para "Fechado" e nada saía. Agora vale o
 * que o relatório já conta como venda.
 */
const naColuna = async (ticketId: number, companyId: number, condicao: string): Promise<boolean> => {
  // Import tardio: carregar o banco no import quebrava as suítes que mockam os
  // models e importam os serviços de conversão por tabela.
  const { default: sequelize } = await import("../database");
  const rows = await sequelize.query(
    `SELECT 1
       FROM "TicketTags" tt
       JOIN "Tags" tg ON tg."id" = tt."tagId"
       LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      WHERE tt."ticketId" = :ticketId
        AND tg."companyId" = :companyId
        AND tg."kanban" = 1
        AND ${condicao}
      LIMIT 1`,
    { replacements: { ticketId, companyId }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
};

export const cardNaColunaDeFechamento = (ticketId: number, companyId: number): Promise<boolean> =>
  naColuna(ticketId, companyId, `COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)`);

export const cardNaColunaDeAgendamento = (ticketId: number, companyId: number): Promise<boolean> =>
  naColuna(ticketId, companyId, `COALESCE(${EH_COLUNA_DE_AGENDAMENTO_TAG("tg")}, false)`);

/**
 * "Esta coluna é de fechamento?" — a mesma régua, para UMA coluna (a de
 * destino de um movimento). Serve à pergunta "como a venda foi feita", que a
 * tela faz quando o card entra em QUALQUER coluna de fechamento — o funil pode
 * ter várias (papel 'closed').
 */
export const colunaEhDeFechamento = async (tagId: number, companyId: number): Promise<boolean> => {
  if (!(Number(tagId) > 0)) return false;
  const { default: sequelize } = await import("../database");
  const rows = await sequelize.query(
    `SELECT 1
       FROM "Tags" tg
       LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      WHERE tg."id" = :tagId
        AND tg."companyId" = :companyId
        AND tg."kanban" = 1
        AND COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)
      LIMIT 1`,
    { replacements: { tagId: Number(tagId), companyId }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
};

/**
 * "Esta coluna é de agendamento?" — a mesma régua de `cardNaColunaDeAgendamento`
 * (papel 'scheduled' ou nome "Agendado"), para UMA coluna. Serve ao aviso do
 * painel de automações: nessa coluna o sistema já devolve o agendamento à Meta
 * sozinho, e uma automação "Disparar conversão" com o mesmo evento contaria em
 * dobro (foi o que aconteceu na Destaque-se em 07/11/2026, com o Purchase).
 */
export const colunaEhDeAgendamento = async (tagId: number, companyId: number): Promise<boolean> => {
  if (!(Number(tagId) > 0)) return false;
  const { default: sequelize } = await import("../database");
  const rows = await sequelize.query(
    `SELECT 1
       FROM "Tags" tg
      WHERE tg."id" = :tagId
        AND tg."companyId" = :companyId
        AND tg."kanban" = 1
        AND COALESCE(${EH_COLUNA_DE_AGENDAMENTO_TAG("tg")}, false)
      LIMIT 1`,
    { replacements: { tagId: Number(tagId), companyId }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
};

/**
 * A coluna do Kanban em que o card está AGORA (id e nome), ou `null` quando ele
 * está na raia "Em aberto". Serve para carimbar no histórico de execuções o
 * que o SISTEMA enviou sozinho (conversão da Meta), na coluna certa.
 */
export const colunaAtualDoCard = async (
  ticketId: number,
  companyId: number
): Promise<{ id: number; name: string } | null> => {
  const { default: sequelize } = await import("../database");
  const rows = (await sequelize.query(
    `SELECT tg."id", tg."name"
       FROM "TicketTags" tt
       JOIN "Tags" tg ON tg."id" = tt."tagId"
      WHERE tt."ticketId" = :ticketId
        AND tg."companyId" = :companyId
        AND tg."kanban" = 1
      ORDER BY tt."updatedAt" DESC
      LIMIT 1`,
    { replacements: { ticketId, companyId }, type: QueryTypes.SELECT }
  )) as Array<{ id: number; name: string }>;
  return rows[0] ? { id: Number(rows[0].id), name: rows[0].name } : null;
};
