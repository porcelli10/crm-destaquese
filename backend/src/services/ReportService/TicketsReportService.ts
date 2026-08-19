import { Op, literal, QueryTypes } from "sequelize";

import sequelize from "../../database";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Queue from "../../models/Queue";
import User from "../../models/User";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";
import {
  messageTimesCtes,
  messageTimesSelect,
  parseMessageTimes,
  toNumber,
  toMinutes
} from "./messageTimes";

export interface TicketsReportRequest {
  companyId: number;
  dateFrom?: string;
  dateTo?: string;
  tagIds?: any;
  tagMode?: string;
  queueIds?: any;
  userIds?: any;
  whatsappIds?: any;
  closeReasonIds?: any;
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
  // O nome COPIADO no fechamento, não lido por join: renomear o motivo depois
  // não reescreve o que já foi fechado.
  closeReason: string | null;
  closeNote: string | null;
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
  const parts: string[] = [
    `${t}."companyId" = ${Number(params.companyId)}`,
    // Conversa IMPORTADA do app do celular não é atendimento desta operação.
    // Os tickets nascem sem atendente, e "IA" na tela quer dizer
    // `userId IS NULL` — contá-los inflaria justamente a métrica pela qual a
    // operação se mede.
    `${t}."importedHistory" = false`
  ];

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

  // Filtra pelo VÍNCULO e não pelo texto: corrigir uma digitação no cadastro
  // não pode partir o mesmo motivo em dois filtros diferentes. É também por
  // isso que a exclusão de motivo só DESATIVA — apagar zeraria este id (a FK é
  // `SET NULL`) e os atendimentos sumiriam do filtro sem sumir do gráfico.
  const closeReasons = toIds(params.closeReasonIds);
  if (closeReasons.length)
    parts.push(`${t}."closeReasonId" IN (${closeReasons.join(",")})`);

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

/**
 * Resumo e gráficos numa consulta só. Os tempos vêm de `messageTimes`, o mesmo
 * módulo que o Dashboard usa — ver lá o porquê de medir pela mensagem.
 */
const aggregate = async (params: TicketsReportRequest) => {
  const where = buildWhere(params);

  const query = `
    WITH filtered AS (
      SELECT "Ticket"."id", "Ticket"."status", "Ticket"."createdAt",
             "Ticket"."userId", "Ticket"."contactId",
             "Ticket"."closeReasonId", "Ticket"."closeReason"
      FROM "Tickets" AS "Ticket"
      WHERE ${where}
    ),
    ${messageTimesCtes("filtered")}
    SELECT
      (SELECT count(*) FROM filtered) AS "total",
      (SELECT count(*) FROM filtered WHERE "status" = 'open') AS "open",
      (SELECT count(*) FROM filtered WHERE "status" = 'pending') AS "pending",
      (SELECT count(*) FROM filtered WHERE "status" = 'closed') AS "closed",
      (SELECT count(DISTINCT "contactId") FROM filtered) AS "contacts",
      (SELECT count(*) FROM filtered WHERE "userId" IS NULL) AS "aiHandled",
      (SELECT count(*) FROM filtered WHERE "userId" IS NOT NULL) AS "humanHandled",
${messageTimesSelect()},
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
      ) g) AS "byTag",
      -- Origem em anúncio (Click-to-WhatsApp). JOIN e não LEFT JOIN: aqui só
      -- interessa quem veio de anúncio; o resto do relatório já conta o total.
      (SELECT count(*) FROM filtered f
        JOIN "TicketReferrals" r ON r."ticketId" = f."id") AS "fromAds",
      -- Quantos dos finalizados têm motivo. A cobertura vai colada ao gráfico:
      -- um gráfico de motivos que não diz quantos ficaram de fora convida a
      -- ler a maior barra como "o que mais acontece", quando pode ser só o
      -- pedaço que alguém preencheu.
      (SELECT count(*) FROM filtered
        WHERE "status" = 'closed'
          AND ("closeReasonId" IS NOT NULL OR "closeReason" IS NOT NULL))
        AS "closedWithReason",
      (SELECT coalesce(json_agg(m ORDER BY m.total DESC), '[]'::json) FROM (
        -- Agrupa pelo VÍNCULO e rotula pelo nome ATUAL do motivo; a fotografia
        -- guardada na linha é o resgate para o caso de o vínculo ter se
        -- perdido. Agrupar pelo texto racharia a barra a cada renomeação.
        SELECT f."closeReasonId" AS id,
               coalesce(cr."name", f."closeReason") AS nome,
               count(*) AS total
        FROM filtered f
        LEFT JOIN "TicketCloseReasons" cr ON cr."id" = f."closeReasonId"
        WHERE f."status" = 'closed'
          AND (f."closeReasonId" IS NOT NULL OR f."closeReason" IS NOT NULL)
        GROUP BY 1, 2
      ) m) AS "byCloseReason",
      (SELECT coalesce(json_agg(a ORDER BY a.total DESC), '[]'::json) FROM (
        SELECT r."sourceId" AS id,
               coalesce(NULLIF(r."headline", ''), r."sourceId") AS titulo,
               r."sourceType" AS tipo,
               count(*) AS total
        FROM filtered f
        JOIN "TicketReferrals" r ON r."ticketId" = f."id"
        GROUP BY 1, 2, 3
      ) a) AS "byAd";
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
      fromAds: toNumber(row?.fromAds),
      closedWithReason: toNumber(row?.closedWithReason),
      ...parseMessageTimes(row)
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
      })),
      byAd: (row?.byAd || []).map((a: any) => ({
        id: a.id,
        title: a.titulo,
        type: a.tipo,
        total: toNumber(a.total)
      })),
      byCloseReason: (row?.byCloseReason || []).map((m: any) => ({
        id: m.id,
        name: m.nome,
        total: toNumber(m.total)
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
      "whatsappId",
      "closeReason",
      "closeNote"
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
      closeReason: ticket.closeReason || null,
      closeNote: ticket.closeNote || null,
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
