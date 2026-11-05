import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import User from "../../models/User";
import { isValidStatus } from "./serviceOrderStatus";
import NotifyServiceOrderStatusService from "./NotifyServiceOrderStatusService";
import { aplicarTomador, comoObjeto, guardarTomadorNoContato } from "./tomadorDaOs";
import ContatoDaOsPeloTelefoneService from "./ContatoDaOsPeloTelefoneService";
import ConsumeServiceOrderStockService from "../StockServices/ConsumeServiceOrderStockService";
import CreateReceivableFromServiceOrderService from "../FinancialServices/CreateReceivableFromServiceOrderService";
import LancarVendaDaOsService, { AjustarVendaDaOsService } from "./LancarVendaDaOsService";
import {
  ServiceOrderItemData,
  WRITABLE_FIELDS,
  calculateTotal,
  toNumber,
  toDateOrNull,
  toIntOrNull,
  reloadServiceOrder,
  emitServiceOrder,
  appendStatusHistory
} from "./helpers";

interface Request {
  id: string | number;
  companyId: number;
  userId?: number;
  items?: ServiceOrderItemData[];
  [key: string]: any;
}

// Os mesmos campos graváveis da criação, mais o revínculo com contato/ticket.
// Tudo que não estiver aqui (number, companyId, totalValue, statusHistory...)
// é ignorado de propósito.
const EDITABLE_FIELDS = [...WRITABLE_FIELDS, "contactId", "ticketId"];

const UpdateServiceOrderService = async ({
  id,
  companyId,
  userId,
  items,
  ...data
}: Request): Promise<ServiceOrder> => {
  const serviceOrder = await ServiceOrder.findOne({
    where: { id, companyId },
    include: [{ model: ServiceOrderItem, as: "items" }]
  });

  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  if (data.status && !isValidStatus(data.status)) {
    throw new AppError("ERR_INVALID_SERVICE_ORDER_STATUS");
  }

  const payload: any = {};
  EDITABLE_FIELDS.forEach(field => {
    if (data[field] !== undefined) {
      payload[field] = data[field];
    }
  });

  if (payload.discount !== undefined) {
    payload.discount = toNumber(payload.discount);
  }
  if (payload.warrantyDays !== undefined) {
    payload.warrantyDays = Math.trunc(toNumber(payload.warrantyDays));
  }
  if (payload.installments !== undefined) {
    payload.installments = toIntOrNull(payload.installments);
  }
  if (payload.deliveryForecast !== undefined) {
    payload.deliveryForecast = toDateOrNull(payload.deliveryForecast);
  }
  if (payload.closedAt !== undefined) {
    payload.closedAt = toDateOrNull(payload.closedAt);
  }

  const statusChanged =
    payload.status !== undefined && payload.status !== serviceOrder.status;

  if (statusChanged) {
    const user = userId ? await User.findByPk(userId) : null;

    payload.statusHistory = appendStatusHistory(serviceOrder.statusHistory, {
      status: payload.status,
      userId,
      userName: user?.name
    });

    // Carimba as datas do fluxo na primeira vez que o status é atingido.
    if (payload.status === "aprovado" && !serviceOrder.approvedAt) {
      payload.approvedAt = new Date();
    }
    // Só carimba sozinha se ninguém informou a data de saída no mesmo salvamento.
    if (
      payload.status === "concluido" &&
      !serviceOrder.closedAt &&
      payload.closedAt === undefined
    ) {
      payload.closedAt = new Date();
    }
  }

  // Itens só são tocados quando vêm no payload: um PATCH de status não pode
  // apagar o orçamento.
  if (items !== undefined) {
    await ServiceOrderItem.destroy({ where: { serviceOrderId: serviceOrder.id } });

    if (items.length) {
      await ServiceOrderItem.bulkCreate(
        items.map(item => ({
          serviceOrderId: serviceOrder.id,
          productId: item.productId || null,
          description: item.description,
          type: item.type || "servico",
          quantity: toNumber(item.quantity) || 1,
          unitPrice: toNumber(item.unitPrice)
        })) as any
      );
    }
  }

  // O total sempre reflete os itens atuais + o desconto atual, venham eles do
  // payload ou do que já estava gravado.
  const effectiveItems =
    items !== undefined
      ? items
      : (serviceOrder.items || []).map(item => ({
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice
        }));

  const effectiveDiscount =
    payload.discount !== undefined ? payload.discount : serviceOrder.discount;

  payload.totalValue = calculateTotal(effectiveItems, effectiveDiscount);

  /*
   * O.S. sem contato ganha o vínculo pelo telefone que ficou (ou acabou de
   * ficar) gravado — o mesmo que a criação faz. Só quando NÃO há contato: um
   * contato escolhido pela pessoa, ou herdado do atendimento, nunca é trocado
   * por causa de um telefone corrigido. Um `contactId` explícito no payload
   * (inclusive nulo, para desvincular) continua valendo como veio.
   */
  const contatoFinal =
    payload.contactId !== undefined ? payload.contactId : serviceOrder.contactId;
  const telefoneFinal =
    payload.customerPhone !== undefined
      ? payload.customerPhone
      : serviceOrder.customerPhone;
  if (!contatoFinal && payload.contactId === undefined && telefoneFinal) {
    const achado = await ContatoDaOsPeloTelefoneService(telefoneFinal, companyId);
    if (achado) payload.contactId = achado;
  }

  aplicarTomador(payload, comoObjeto(serviceOrder));

  const totalAntes = Number(serviceOrder.totalValue) || 0;
  await serviceOrder.update(payload);

  const updated = await reloadServiceOrder(serviceOrder.id);

  await guardarTomadorNoContato(updated.contactId, companyId, comoObjeto(updated));

  emitServiceOrder(companyId, "update", updated);

  // Aviso automático ao cliente (o serviço decide se aquele status avisa).
  // Depois do emit para o painel não ficar esperando o WhatsApp responder.
  if (statusChanged) {
    await NotifyServiceOrderStatusService({
      serviceOrder: updated,
      companyId,
      status: payload.status
    });

    // Baixa das peças no estoque, se este for o status configurado. Também
    // best-effort: falha em baixar peça não desfaz a mudança de status.
    await ConsumeServiceOrderStockService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId
    });

    // Conta a receber. Idem: best-effort.
    await CreateReceivableFromServiceOrderService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId
    });

    // O.S. concluída vira venda no card do lead (valor + coluna de
    // fechamento). Idem: nunca lança.
    await LancarVendaDaOsService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId
    });
  }

  // O.S. já concluída teve o total mudado: o card do lead acompanha. (Quem
  // está sendo concluída agora já entrou acima, com o total novo.)
  if (
    !statusChanged &&
    updated.status === "concluido" &&
    Number(updated.totalValue || 0) !== totalAntes
  ) {
    await AjustarVendaDaOsService({ serviceOrder: updated, companyId, userId });
  }

  return updated;
};

export default UpdateServiceOrderService;
