import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import { serviceOrderIncludes } from "./helpers";

const ShowServiceOrderService = async (
  id: string | number,
  companyId: number
): Promise<ServiceOrder> => {
  const serviceOrder = await ServiceOrder.findOne({
    where: { id, companyId },
    include: serviceOrderIncludes,
    order: [[{ model: ServiceOrderItem, as: "items" }, "id", "ASC"]]
  });

  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  return serviceOrder;
};

export default ShowServiceOrderService;
