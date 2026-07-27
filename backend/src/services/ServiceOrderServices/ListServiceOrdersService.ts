import { Op, WhereOptions } from "sequelize";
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
  pageNumber = 1
}: Request): Promise<Response> => {
  const where: WhereOptions = { companyId };

  if (status) {
    // Aceita "aberto,avaliacao" para filtrar por vários de uma vez.
    const statuses = String(status)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    if (statuses.length) {
      (where as any).status = { [Op.in]: statuses };
    }
  }

  if (contactId) {
    (where as any).contactId = contactId;
  }

  if (ticketId) {
    (where as any).ticketId = ticketId;
  }

  if (dateFrom || dateTo) {
    const range: any = {};
    if (dateFrom) range[Op.gte] = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) range[Op.lte] = new Date(`${dateTo}T23:59:59`);
    (where as any).createdAt = range;
  }

  if (searchParam) {
    const term = `%${searchParam.toLowerCase().trim()}%`;
    const numeric = parseInt(searchParam.replace(/\D/g, ""), 10);

    (where as any)[Op.or] = [
      { customerName: { [Op.iLike]: term } },
      { customerPhone: { [Op.iLike]: term } },
      { brand: { [Op.iLike]: term } },
      { model: { [Op.iLike]: term } },
      { serialNumber: { [Op.iLike]: term } },
      { equipmentType: { [Op.iLike]: term } },
      ...(Number.isFinite(numeric) ? [{ number: numeric }] : [])
    ];
  }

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
