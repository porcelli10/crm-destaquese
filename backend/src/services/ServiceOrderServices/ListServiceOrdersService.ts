import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { buildServiceOrderWhere } from "./serviceOrderFilters";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Contact from "../../models/Contact";
import User from "../../models/User";

interface Request {
  companyId: number;
  searchParam?: string;
  status?: string;
  contactId?: string | number;
  ticketId?: string | number;
  dateFrom?: string;
  dateTo?: string;
  emAndamento?: boolean | string;
  aguardandoPeca?: boolean | string;
  tipo?: string;
  tecnicoId?: string | number;
  prazo?: string;
  pageNumber?: string | number;
}

interface Response {
  serviceOrders: ServiceOrder[];
  count: number;
  hasMore: boolean;
}

const ListServiceOrdersService = async ({
  companyId,
  searchParam,
  status,
  contactId,
  ticketId,
  dateFrom,
  dateTo,
  emAndamento,
  aguardandoPeca,
  tipo,
  tecnicoId,
  prazo,
  pageNumber = 1
}: Request): Promise<Response> => {
  const where = buildServiceOrderWhere({
    companyId,
    searchParam,
    status,
    contactId,
    ticketId,
    dateFrom,
    dateTo,
    emAndamento,
    aguardandoPeca,
    tipo,
    tecnicoId,
    prazo
  });

  const limit = 20;
  const offset = limit * (Number(pageNumber) - 1);

  const { count, rows: serviceOrders } = await ServiceOrder.findAndCountAll({
    where,
    limit,
    offset,
    distinct: true,
    order: [["number", "DESC"]],
    include: [
      { model: ServiceOrderItem, as: "items" },
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number"]
      },
      {
        model: User,
        as: "user",
        attributes: ["id", "name"]
      },
      {
        model: User,
        as: "technician",
        attributes: ["id", "name"]
      },
      {
        model: ServiceOrderSituation,
        as: "situation",
        attributes: ["id", "name", "color", "baseStatus"]
      }
    ]
  });

  return {
    serviceOrders,
    count,
    hasMore: count > offset + serviceOrders.length
  };
};

export default ListServiceOrdersService;
