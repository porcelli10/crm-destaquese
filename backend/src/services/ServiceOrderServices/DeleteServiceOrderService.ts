import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import { emitServiceOrder } from "./helpers";

const DeleteServiceOrderService = async (
  id: string | number,
  companyId: number
): Promise<void> => {
  const serviceOrder = await ServiceOrder.findOne({
    where: { id, companyId }
  });

  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  // Os itens caem junto pelo ON DELETE CASCADE da FK.
  await serviceOrder.destroy();

  emitServiceOrder(companyId, "delete", { id: Number(id) });
};

export default DeleteServiceOrderService;
