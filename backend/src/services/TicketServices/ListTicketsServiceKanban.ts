import { Op, fn, where, col, Filterable, Includeable } from "sequelize";
import { startOfDay, endOfDay, parseISO } from "date-fns";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Queue from "../../models/Queue";
import User from "../../models/User";
import ShowUserService from "../UserServices/ShowUserService";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { intersection } from "lodash";
import Whatsapp from "../../models/Whatsapp";
import Schedule from "../../models/Schedule";
import TicketCustomField from "../../models/TicketCustomField";

interface Request {
  searchParam?: string;
  pageNumber?: string;
  status?: string;
  date?: string;
  updatedAt?: string;
  showAll?: string;
  userId: string;
  withUnreadMessages?: string;
  queueIds: number[];
  tags: number[];
  users: number[];
  companyId: number;
}

interface Response {
  tickets: Ticket[];
  count: number;
  hasMore: boolean;
}

const ListTicketsServiceKanban = async ({
  searchParam = "",
  pageNumber = "1",
  queueIds,
  tags,
  users,
  status,
  date,
  updatedAt,
  showAll,
  userId,
  withUnreadMessages,
  companyId
}: Request): Promise<Response> => {
  let whereCondition: Filterable["where"] = {
    [Op.or]: [{ userId }, { status: "pending" }],
    queueId: { [Op.or]: [queueIds, null] }
  };
  let includeCondition: Includeable[];

  includeCondition = [
    {
      model: Contact,
      as: "contact",
      attributes: ["id", "name", "number", "email"]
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
      attributes: ["id", "name", "color"]
    },
    {
      model: Whatsapp,
      as: "whatsapp",
      attributes: ["name", "channel"]
    },
  ];

  if (showAll === "true") {
    whereCondition = {}; 
  } else {
    whereCondition = {
      ...whereCondition,
      queueId: { [Op.or]: [queueIds, null] }
    };
  }

  // Mantém no board os atendimentos FINALIZADOS que ainda estão numa coluna do
  // Kanban: encerrar o atendimento (status "closed") não pode fazer o card
  // sumir da pipeline. Tickets fechados que NÃO estão em nenhuma coluna (o
  // histórico que nunca entrou no funil) continuam de fora — senão a coluna
  // "Aberto" receberia todos os atendimentos já encerrados da empresa.
  const kanbanTags = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id"]
  });
  const kanbanTagIds = kanbanTags.map(t => t.id);

  let pipelineTicketIds: number[] = [];
  if (kanbanTagIds.length) {
    const pipelineTicketTags = await TicketTag.findAll({
      where: { tagId: { [Op.in]: kanbanTagIds } },
      attributes: ["ticketId"]
    });
    pipelineTicketIds = [...new Set(pipelineTicketTags.map(t => t.ticketId))];
  }

  // Usa [Op.and] (e não a chave `status` direta) para sobreviver ao spread do
  // bloco de busca abaixo, que redefine [Op.or].
  whereCondition = {
    ...whereCondition,
    [Op.and]: [
      ...(((whereCondition as any)[Op.and] as any[]) || []),
      {
        [Op.or]: [
          { status: { [Op.in]: ["pending", "open"] } },
          ...(pipelineTicketIds.length
            ? [{ id: { [Op.in]: pipelineTicketIds } }]
            : [])
        ]
      }
    ]
  };

  if (searchParam) {
    const sanitizedSearchParam = searchParam.toLocaleLowerCase().trim();

    includeCondition = [
      ...includeCondition,
      {
        model: Message,
        as: "messages",
        attributes: ["id", "body"],
        where: {
          body: where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        required: false,
        duplicating: false
      }
    ];

    whereCondition = {
      ...whereCondition,
      [Op.or]: [
        {
          "$contact.name$": where(
            fn("LOWER", col("contact.name")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        { "$contact.number$": { [Op.like]: `%${sanitizedSearchParam}%` } },
        {
          "$message.body$": where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        }
      ]
    };
  }

  if (date) {
    whereCondition = {
      createdAt: {
        [Op.between]: [+startOfDay(parseISO(date)), +endOfDay(parseISO(date))]
      }
    };
  }

  if (updatedAt) {
    whereCondition = {
      updatedAt: {
        [Op.between]: [
          +startOfDay(parseISO(updatedAt)),
          +endOfDay(parseISO(updatedAt))
        ]
      }
    };
  }

  if (withUnreadMessages === "true") {
    const user = await ShowUserService(userId);
    const userQueueIds = user.queues.map(queue => queue.id);

    whereCondition = {
      [Op.or]: [{ userId }, { status: "pending" }],
      queueId: { [Op.or]: [userQueueIds, null] },
      unreadMessages: { [Op.gt]: 0 }
    };
  }

  if (Array.isArray(tags) && tags.length > 0) {
    const ticketsTagFilter: any[] | null = [];
    for (let tag of tags) {
      const ticketTags = await TicketTag.findAll({
        where: { tagId: tag }
      });
      if (ticketTags) {
        ticketsTagFilter.push(ticketTags.map(t => t.ticketId));
      }
    }

    const ticketsIntersection: number[] = intersection(...ticketsTagFilter);

    whereCondition = {
      ...whereCondition,
      id: {
        [Op.in]: ticketsIntersection
      }
    };
  }

  if (Array.isArray(users) && users.length > 0) {
    const ticketsUserFilter: any[] | null = [];
    for (let user of users) {
      const ticketUsers = await Ticket.findAll({
        where: { userId: user }
      });
      if (ticketUsers) {
        ticketsUserFilter.push(ticketUsers.map(t => t.id));
      }
    }

    const ticketsIntersection: number[] = intersection(...ticketsUserFilter);

    whereCondition = {
      ...whereCondition,
      id: {
        [Op.in]: ticketsIntersection
      }
    };
  }

  whereCondition = {
    ...whereCondition,
    companyId
  };

  const { count, rows: tickets } = await Ticket.findAndCountAll({
    where: whereCondition,
    include: includeCondition,
    distinct: true,
    order: [["updatedAt", "DESC"]],
    subQuery: false
  });

  // Anexa o próximo agendamento (mensagem futura ainda não enviada) de cada
  // ticket, para exibição no card do Kanban.
  const ticketIds = tickets.map(t => t.id);
  if (ticketIds.length) {
    const schedules = await Schedule.findAll({
      where: {
        ticketId: { [Op.in]: ticketIds },
        sentAt: { [Op.is]: null },
        sendAt: { [Op.gte]: new Date() }
      },
      attributes: ["id", "ticketId", "body", "sendAt"],
      order: [["sendAt", "ASC"]]
    });

    const nextByTicket: Record<number, Schedule> = {};
    for (const s of schedules) {
      if (!nextByTicket[s.ticketId]) nextByTicket[s.ticketId] = s; // asc => o mais próximo
    }

    tickets.forEach(t =>
      t.setDataValue("nextSchedule" as any, nextByTicket[t.id] || null)
    );

    // Campos personalizados (preenchidos via API) para exibição no card.
    const customFields = await TicketCustomField.findAll({
      where: {
        ticketId: { [Op.in]: ticketIds },
        // "_..." são marcadores internos de automação, não exibidos no card
        name: { [Op.notLike]: "\\_%" }
      },
      attributes: ["id", "ticketId", "name", "value"],
      order: [["id", "ASC"]]
    });

    const cfByTicket: Record<number, any[]> = {};
    for (const cf of customFields) {
      (cfByTicket[cf.ticketId] = cfByTicket[cf.ticketId] || []).push({
        id: cf.id,
        name: cf.name,
        value: cf.value
      });
    }

    tickets.forEach(t =>
      t.setDataValue("customFields" as any, cfByTicket[t.id] || [])
    );
  }

  return {
    tickets,
    count,
    hasMore: false
  };
};

export default ListTicketsServiceKanban;