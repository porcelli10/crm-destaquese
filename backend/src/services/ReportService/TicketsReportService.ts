import { Op, literal, fn, col } from "sequelize";
import { startOfDay, endOfDay, parseISO } from "date-fns";

import Ticket from "../../models/Ticket";
import TicketTraking from "../../models/TicketTraking";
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
  queuedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  waitTime: number | null;
  supportTime: number | null;
}

export interface TicketsReportSummary {
  total: number;
  open: number;
  pending: number;
  closed: number;
  finished: number;
  contacts: number;
  avgWaitTime: number | null;
  avgSupportTime: number | null;
}

export interface TicketsReportResponse {
  tickets: TicketsReportRow[];
  count: number;
  hasMore: boolean;
  summary: TicketsReportSummary;
}

const PAGE_SIZE = 30;

/**
 * Ids chegam pela query string (string, array de string, lixo). Vira inteiro
 * positivo ou não entra — o filtro de tags monta SQL cru, então nada aqui pode
 * passar sem checagem.
 */
const toIds = (value: any): number[] => {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0);
};

const minutesBetween = (start?: Date | null, end?: Date | null) => {
  if (!start || !end) return null;
  const diff =
    (new Date(end).getTime() - new Date(start).getTime()) / (1000 * 60);
  return diff >= 0 ? Math.round(diff) : null;
};

/**
 * `alias` é o nome que o Ticket recebe no SQL. Na consulta principal é
 * "Ticket" (nome do model); quando o mesmo filtro entra num include, o Sequelize
 * usa o nome da associação — "ticket", minúsculo. O SQL cru do filtro de
 * etiquetas precisa acompanhar, senão a coluna não existe.
 */
const buildWhere = (
  {
    companyId,
    dateFrom,
    dateTo,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    status
  }: TicketsReportRequest,
  alias = "Ticket"
) => {
  const where: any = { companyId };
  const and: any[] = [];

  if (status) {
    where.status = status;
  }

  const queues = toIds(queueIds);
  if (queues.length) {
    where.queueId = { [Op.in]: queues };
  }

  const users = toIds(userIds);
  if (users.length) {
    where.userId = { [Op.in]: users };
  }

  const whatsapps = toIds(whatsappIds);
  if (whatsapps.length) {
    where.whatsappId = { [Op.in]: whatsapps };
  }

  // O relatório é sobre o atendimento, então o período corta pela abertura do
  // ticket. Data solta (só "de" ou só "até") continua valendo.
  if (dateFrom || dateTo) {
    const createdAt: any = {};
    if (dateFrom) createdAt[Op.gte] = startOfDay(parseISO(dateFrom));
    if (dateTo) createdAt[Op.lte] = endOfDay(parseISO(dateTo));
    where.createdAt = createdAt;
  }

  const tags = toIds(tagIds);
  if (tags.length) {
    const ids = tags.join(",");
    // "todas" exige que o ticket tenha as N etiquetas; "qualquer" basta uma.
    // Subconsulta em vez de trazer os ids para o Node: a lista de tickets com
    // uma etiqueta comum pode ter dezenas de milhares de linhas.
    const subQuery =
      tagMode === "all"
        ? `SELECT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids}) ` +
          `GROUP BY tt."ticketId" HAVING COUNT(DISTINCT tt."tagId") = ${tags.length}`
        : `SELECT DISTINCT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids})`;

    and.push(literal(`"${alias}"."id" IN (${subQuery})`));
  }

  if (and.length) {
    where[Op.and] = and;
  }

  return where;
};

const TicketsReportService = async (
  params: TicketsReportRequest
): Promise<TicketsReportResponse> => {
  const where = buildWhere(params);
  const pageNumber = Math.max(1, Number(params.pageNumber) || 1);
  const offset = PAGE_SIZE * (pageNumber - 1);

  const tickets = await Ticket.findAll({
    where,
    // As chaves estrangeiras entram na lista de propósito: com `limit` mais o
    // include de etiquetas (belongsToMany), o Sequelize pagina numa subconsulta
    // e depois junta por fora. O que não estiver selecionado aqui some da
    // subconsulta e o JOIN quebra com "column Ticket.contactId does not exist".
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
      {
        model: Queue,
        as: "queue",
        attributes: ["id", "name", "color"]
      },
      {
        model: User,
        as: "user",
        attributes: ["id", "name"]
      },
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

  // Os tempos de espera/atendimento vivem no TicketTraking, não no Ticket. Uma
  // consulta separada para a página evita um include a mais atrapalhando a
  // paginação do belongsToMany das etiquetas.
  const ticketIds = tickets.map(ticket => ticket.id);
  const trakings = ticketIds.length
    ? await TicketTraking.findAll({
        where: { ticketId: { [Op.in]: ticketIds } },
        attributes: [
          "ticketId",
          "queuedAt",
          "startedAt",
          "finishedAt",
          "ratingAt"
        ],
        order: [["id", "ASC"]]
      })
    : [];

  // Um ticket reaberto gera vários trakings; o último é o que descreve o
  // atendimento atual.
  const trakingByTicket = new Map<number, TicketTraking>();
  trakings.forEach(traking => {
    trakingByTicket.set(traking.ticketId, traking);
  });

  const rows: TicketsReportRow[] = tickets.map(ticket => {
    const traking = trakingByTicket.get(ticket.id);
    const finishedAt = traking?.finishedAt || null;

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
      tags: (ticket.tags || []).map(tag => ({
        id: tag.id,
        name: tag.name,
        color: tag.color
      })),
      queuedAt: traking?.queuedAt || null,
      startedAt: traking?.startedAt || null,
      finishedAt,
      waitTime: minutesBetween(traking?.queuedAt, traking?.startedAt),
      supportTime: minutesBetween(
        traking?.startedAt,
        traking?.ratingAt || finishedAt
      )
    };
  });

  const count = await Ticket.count({ where });

  const statusRows: any[] = await Ticket.findAll({
    where,
    attributes: ["status", [fn("COUNT", col("Ticket.id")), "total"]],
    group: ["status"],
    raw: true
  });

  const byStatus = statusRows.reduce(
    (acc: Record<string, number>, row: any) => {
      acc[row.status] = Number(row.total) || 0;
      return acc;
    },
    {}
  );

  const contacts = await Ticket.count({
    where,
    distinct: true,
    col: "contactId"
  });

  // Médias sobre TODO o conjunto filtrado, não só a página exibida.
  const [times]: any[] = await TicketTraking.findAll({
    attributes: [
      [
        fn(
          "AVG",
          literal(
            `CASE WHEN "TicketTraking"."startedAt" IS NOT NULL AND "TicketTraking"."queuedAt" IS NOT NULL ` +
              `THEN EXTRACT(EPOCH FROM ("TicketTraking"."startedAt" - "TicketTraking"."queuedAt")) END`
          )
        ),
        "avgWaitSeconds"
      ],
      [
        fn(
          "AVG",
          literal(
            `CASE WHEN "TicketTraking"."finishedAt" IS NOT NULL AND "TicketTraking"."startedAt" IS NOT NULL ` +
              `THEN EXTRACT(EPOCH FROM (COALESCE("TicketTraking"."ratingAt", "TicketTraking"."finishedAt") - "TicketTraking"."startedAt")) END`
          )
        ),
        "avgSupportSeconds"
      ],
      [
        fn(
          "COUNT",
          literal(
            `CASE WHEN "TicketTraking"."finishedAt" IS NOT NULL THEN 1 END`
          )
        ),
        "finished"
      ]
    ],
    include: [
      {
        model: Ticket,
        as: "ticket",
        attributes: [],
        where: buildWhere(params, "ticket"),
        required: true
      }
    ],
    raw: true
  });

  // O AVG do Postgres devolve NULL quando nenhuma linha entra na conta, e
  // `Number(null)` é 0 — sem esta guarda, "não há dado" viraria "0m" na tela,
  // que é um número errado, não um vazio.
  const toMinutes = (seconds: any) => {
    if (seconds === null || seconds === undefined || seconds === "") {
      return null;
    }
    const value = Number(seconds);
    return Number.isFinite(value) ? Math.round(value / 60) : null;
  };

  return {
    tickets: rows,
    count,
    hasMore: count > offset + rows.length,
    summary: {
      total: count,
      open: byStatus.open || 0,
      pending: byStatus.pending || 0,
      closed: byStatus.closed || 0,
      finished: Number(times?.finished) || 0,
      contacts,
      avgWaitTime: toMinutes(times?.avgWaitSeconds),
      avgSupportTime: toMinutes(times?.avgSupportSeconds)
    }
  };
};

export default TicketsReportService;
