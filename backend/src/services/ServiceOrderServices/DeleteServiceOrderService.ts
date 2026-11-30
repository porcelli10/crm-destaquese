import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import { emitServiceOrder } from "./helpers";
import agendarAgendaDaPrevisao, { retratoDaOs } from "./AgendaDaPrevisaoService";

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

  // Retrato antes do destroy: depois dele não há linha para reler o
  // compromisso da agenda que precisa sair junto.
  const retrato = retratoDaOs(serviceOrder);

  // Os itens caem junto pelo ON DELETE CASCADE da FK.
  await serviceOrder.destroy();

  emitServiceOrder(companyId, "delete", { id: Number(id) });

  // O compromisso da previsão de entrega sai da agenda (só se houver um).
  // Sem await: segundo plano, nunca lança.
  if (retrato.agendaEventoId) {
    void agendarAgendaDaPrevisao({
      companyId,
      serviceOrderId: retrato.id,
      excluida: retrato
    });
  }
};

export default DeleteServiceOrderService;
