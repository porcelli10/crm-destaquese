import { Op, literal, QueryTypes } from "sequelize";

import sequelize from "../../database";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Queue from "../../models/Queue";
import User from "../../models/User";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";

export interface TicketsReportRequest {
  companyId: number;
  dateFrom?: string;
  dateTo?: string;
  tagIds?: any;
  tagMode?: string;
  queueIds?: any;
  userIds?: any;
  whatsappIds?: any;
  status?: string;
  pageNumber?: string;
}

export interface TicketsReportRow {
  id: number;
  status: string;
  createdAt: Date;
  contactName: string;
  contactNumber: string;
  whatsappName: string | null;
  channel: string | null;
  queueName: string | null;
  queueColor: string | null;
  userName: string | null;
  tags: { id: number; name: string; color: string }[];
  firstResponse: number | null;
  lastMessageAt: Date | null;
}

export interface TicketsReportResponse {
  tickets: TicketsReportRow[];
  count: number;
  hasMore: boolean;
  summary: any;
  charts: any;
}

const PAGE_SIZE = 30;

const STATUSES = ["open", "pending", "closed"];

/**
 * Ids chegam pela query string (string, array, lixo). Vira inteiro positivo ou
 * não entra. Toda a cláusula WHERE deste serviço é SQL cru — nada aqui pode
 * passar sem checagem.
 */
const toIds = (value: any): number[] => {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0);
};

const isDate = (value: any): boolean =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * O filtro tem UMA implementação, em SQL cru, e as duas consultas do relatório
 * a reaproveitam: a listagem paginada (via `literal`, dentro do Sequelize) e a
 * consulta de agregados. Duas implementações divergiriam, e um resumo que não
 * bate com a lista embaixo dele é pior do que não ter resumo.
 *
 * `alias` é o nome que a tabela de tickets recebe no SQL de quem chama.
 */
const buildWhere = (params: TicketsReportRequest, alias = "Ticket"): string => {
  const t = `"${alias}"`;
  const parts: string[] = [`${t}."companyId" = ${Number(params.companyId)}`];

  if (params.status && STATUSES.includes(params.status)) {
    parts.push(`${t}."status" = '${params.status}'`);
  }

  const queues = toIds(params.queueIds);
  if (queues.length) parts.push(`${t}."queueId" IN (${queues.join(",")})`);

  const users = toIds(params.userIds);
  if (users.length) parts.push(`${t}."userId" IN (${users.join(",")})`);

  const whatsapps = toIds(params.whatsappIds);
  if (whatsapps.length)
    parts.push(`${t}."whatsappId" IN (${whatsapps.join(",")})`);

  // O relatório é sobre o atendimento, então o período corta pela abertura do
  // ticket. O fuso é o mesmo do resto da aplicação (config/database.ts).
  if (isDate(params.dateFrom)) {
    parts.push(`${t}."createdAt" >= '${params.dateFrom} 00:00:00-03:00'`);
  }
  if (isDate(params.dateTo)) {
    parts.push(`${t}."createdAt" <= '${params.dateTo} 23:59:59.999-03:00'`);
  }

  const tags = toIds(params.tagIds);
  if (tags.length) {
    const ids = tags.join(",");
    // "todas" exige as N etiquetas no mesmo ticket; "qualquer" basta uma.
    // Subconsulta em vez de trazer ids para o Node: a lista de tickets com uma
    // etiqueta comum passa de 300 já nesta base.
    const sub =
      params.tagMode === "all"
        ? `SELECT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids}) ` +
          `GROUP BY tt."ticketId" HAVING COUNT(DISTINCT tt."tagId") = ${tags.length}`
        : `SELECT DISTINCT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids})`;
    parts.push(`${t}."id" IN (${sub})`);
  }

  return parts.join(" AND ");
};

const toNumber = (value: any): number => Number(value) || 0;

/**
 * NULL do Postgres (nenhuma linha entrou na conta) tem que virar `null`, não 0
 * — `Number(null)` é 0, e "não há dado" apareceria na tela como "0m", que é um
 * número errado, não um vazio.
 */
const toMinutes = (value: any): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  // Duas casas, não inteiro: a mediana de resposta da IA fica em torno de 0,4
  // minuto (26 s) nos dias bons. Arredondar para inteiro aqui transformaria
  // "26 segundos" em "0m" antes mesmo de a tela ter chance de formatar.
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : null;
};

/**
 * Resumo e gráficos numa consulta só.
 *
 * A base do tempo é a MENSAGEM, não o TicketTraking. Nesta operação quem
 * responde é um agente de IA: o ticket vira "open" sem atendente e quase nunca
 * é fechado — na conferência de 2026-07-30, 2 de 408 trakings tinham `queuedAt`
 * e 14 tinham `finishedAt`. Espera e duração medidas por ali descreviam 3% dos
 * atendimentos. O par primeira-mensagem-do-cliente → primeira-resposta existe
 * em 254 dos 392 e mede exatamente o que a IA faz.
 *
 * Mediana, não média: um único caso de 11 dias puxava a média para 4h46 quando
 * metade dos clientes era respondida em 12 minutos.
 */
const aggregate = async (params: TicketsReportRequest) => {
  const where = buildWhere(params);

  const query = `
    WITH filtered AS (
      SELECT "Ticket"."id", "Ticket"."status", "Ticket"."createdAt",
             "Ticket"."userId", "Ticket"."contactId"
      FROM "Tickets" AS "Ticket"
      WHERE ${where}
    ),
    msg AS (
      SELECT m."ticketId",
             min(m."createdAt") FILTER (WHERE NOT m."fromMe") AS first_in,
             min(m."createdAt") FILTER (WHERE m."fromMe")     AS first_out
      FROM "Messages" m
      JOIN filtered f ON f."id" = m."ticketId"
      GROUP BY m."ticketId"
    ),
    resp AS (
      SELECT f."createdAt"::date AS dia,
             EXTRACT(EPOCH FROM (msg.first_out - msg.first_in)) / 60 AS minutos
      FROM filtered f
      JOIN msg ON msg."ticketId" = f."id"
      WHERE msg.first_in IS NOT NULL
        AND msg.first_out IS NOT NULL
        AND msg.first_out > msg.first_in
    ),
    trak AS (
      SELECT DISTINCT ON (tt."ticketId") tt."ticketId", tt."finishedAt"
      FROM "TicketTraking" tt
      JOIN filtered f ON f."id" = tt."ticketId"
      ORDER BY tt."ticketId", tt."id" DESC
    ),
    resol AS (
      SELECT EXTRACT(EPOCH FROM (trak."finishedAt" - f."createdAt")) / 60 AS minutos
      FROM filtered f
      JOIN trak ON trak."ticketId" = f."id"
      WHERE trak."finishedAt" IS NOT NULL
        AND trak."finishedAt" > f."createdAt"
    )
    SELECT
      (SELECT count(*) FROM filtered) AS "total",
      (SELECT count(*) FROM filtered WHERE "status" = 'open') AS "open",
      (SELECT count(*) FROM filtered WHERE "status" = 'pending') AS "pending",
      (SELECT count(*) FROM filtered WHERE "status" = 'closed') AS "closed",
      (SELECT count(DISTINCT "contactId") FROM filtered) AS "contacts",
      (SELECT count(*) FROM filtered WHERE "userId" IS NULL) AS "aiHandled",
      (SELECT count(*) FROM filtered WHERE "userId" IS NOT NULL) AS "humanHandled",
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) FROM resp)
        AS "firstResponseMedian",
      (SELECT count(*) FROM resp) AS "firstResponseSample",
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) FROM resol)
        AS "resolutionMedian",
      (SELECT count(*) FROM resol) AS "resolutionSample",
      (SELECT coalesce(json_agg(d ORDER BY d.dia), '[]'::json) FROM (
        SELECT f."createdAt"::date AS dia,
               count(*) FILTER (WHERE f."userId" IS NULL)     AS ia,
               count(*) FILTER (WHERE f."userId" IS NOT NULL) AS humano
        FROM filtered f GROUP BY 1
      ) d) AS "daily",
      (SELECT coalesce(json_agg(r ORDER BY r.dia), '[]'::json) FROM (
        SELECT dia,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) AS mediana,
               count(*) AS amostra
        FROM resp GROUP BY dia
      ) r) AS "dailyResponse",
      (SELECT coalesce(json_agg(g ORDER BY g.total DESC), '[]'::json) FROM (
        SELECT tag."id", tag."name", tag."color", count(*) AS total
        FROM filtered f
        JOIN "TicketTags" tt ON tt."ticketId" = f."id"
        JOIN "Tags" tag ON tag."id" = tt."tagId"
        GROUP BY 1, 2, 3
      ) g) AS "byTag";
  `;

  const row: any = await sequelize.query(query, {
    type: QueryTypes.SELECT,
    plain: true
  });

  return {
    summary: {
      total: toNumber(row?.total),
      open: toNumber(row?.open),
      pending: toNumber(row?.pending),
      closed: toNumber(row?.closed),
      contacts: toNumber(row?.contacts),
      aiHandled: toNumber(row?.aiHandled),
      humanHandled: toNumber(row?.humanHandled),
      firstResponseMedian: toMinutes(row?.firstResponseMedian),
      firstResponseSample: toNumber(row?.firstResponseSample),
      resolutionMedian: toMinutes(row?.resolutionMedian),
      resolutionSample: toNumber(row?.resolutionSample)
    },
    charts: {
      daily: (row?.daily || []).map((d: any) => ({
        date: d.dia,
        ai: toNumber(d.ia),
        human: toNumber(d.humano)
      })),
      dailyResponse: (row?.dailyResponse || []).map((d: any) => ({
        date: d.dia,
        median: toMinutes(d.mediana),
        sample: toNumber(d.amostra)
      })),
      byTag: (row?.byTag || []).map((t: any) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        total: toNumber(t.total)
      }))
    }
  };
};

const TicketsReportService = async (
  params: TicketsReportRequest
): Promise<TicketsReportResponse> => {
  const where = buildWhere(params);
  const pageNumber = Math.max(1, Number(params.pageNumber) || 1);
  const offset = PAGE_SIZE * (pageNumber - 1);

  const { summary, charts } = await aggregate(params);

  const tickets = await Ticket.findAll({
    where: literal(where) as any,
    // As chaves estrangeiras entram na lista de propósito: com `limit` mais o
    // include de etiquetas (belongsToMany), o Sequelize pagina numa subconsulta
    // e junta por fora. O que não estiver selecionado aqui some da subconsulta
    // e o JOIN quebra com "column Ticket.contactId does not exist".
    attributes: [
      "id",
      "status",
      "createdAt",
      "contactId",
      "queueId",
      "userId",
      "whatsappId"
    ],
    include: [
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number"]
      },
      { model: Queue, as: "queue", attributes: ["id", "name", "color"] },
      { model: User, as: "user", attributes: ["id", "name"] },
      {
        model: Tag,
        as: "tags",
        attributes: ["id", "name", "color"],
        through: { attributes: [] }
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name", "channel"]
      }
    ],
    order: [["createdAt", "DESC"]],
    limit: PAGE_SIZE,
    offset
  });

  // Mesma régua da coluna "1ª resposta" do resumo, só que por linha.
  const ticketIds = tickets.map(ticket => ticket.id);
  const times: any[] = ticketIds.length
    ? await sequelize.query(
        `SELECT m."ticketId",
                min(m."createdAt") FILTER (WHERE NOT m."fromMe") AS first_in,
                min(m."createdAt") FILTER (WHERE m."fromMe")     AS first_out,
                max(m."createdAt")                               AS last_at
         FROM "Messages" m
         WHERE m."ticketId" IN (${ticketIds.join(",")})
         GROUP BY m."ticketId"`,
        { type: QueryTypes.SELECT }
      )
    : [];

  const timeByTicket = new Map<number, any>();
  times.forEach(time => timeByTicket.set(Number(time.ticketId), time));

  const rows: TicketsReportRow[] = tickets.map(ticket => {
    const time = timeByTicket.get(ticket.id);
    const firstIn = time?.first_in ? new Date(time.first_in) : null;
    const firstOut = time?.first_out ? new Date(time.first_out) : null;
    const responded = firstIn && firstOut && firstOut > firstIn;

    return {
      id: ticket.id,
      status: ticket.status,
      createdAt: ticket.createdAt,
      contactName: ticket.contact?.name || "",
      contactNumber: ticket.contact?.number || "",
      whatsappName: ticket.whatsapp?.name || null,
      channel: ticket.whatsapp?.channel || null,
      queueName: ticket.queue?.name || null,
      queueColor: ticket.queue?.color || null,
      userName: ticket.user?.name || null,
      firstResponse: responded
        ? toMinutes((firstOut.getTime() - firstIn.getTime()) / (1000 * 60))
        : null,
      lastMessageAt: time?.last_at ? new Date(time.last_at) : null,
      tags: (ticket.tags || []).map(tag => ({
        id: tag.id,
        name: tag.name,
        color: tag.color
      }))
    };
  });

  return {
    tickets: rows,
    count: summary.total,
    hasMore: summary.total > offset + rows.length,
    summary,
    charts
  };
};

export default TicketsReportService;
