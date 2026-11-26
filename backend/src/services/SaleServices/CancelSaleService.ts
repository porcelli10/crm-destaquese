import AppError from "../../errors/AppError";
import Sale from "../../models/Sale";
import SaleItem from "../../models/SaleItem";
import SalePayment from "../../models/SalePayment";
import Product from "../../models/Product";
import FinancialEntry from "../../models/FinancialEntry";
import MoveStockService from "../StockServices/MoveStockService";
import { logger } from "../../utils/logger";

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

interface Request {
  saleId: number | string;
  companyId: number;
  userId?: number | null;
}

/**
 * Estorna uma venda fechada: devolve o estoque de cada item e remove os
 * lançamentos financeiros ainda em aberto (os já pagos ficam como histórico
 * com prefixo "ESTORNO").
 *
 * Venda em rascunho pode simplesmente ser deletada — esse serviço é só para
 * "fechada". Cancelada não pode ser cancelada duas vezes.
 */
const CancelSaleService = async ({
  saleId,
  companyId,
  userId
}: Request): Promise<Sale> => {
  const sale = await Sale.findOne({
    where: { id: saleId, companyId },
    include: [
      { model: SaleItem, include: [{ model: Product }] },
      { model: SalePayment }
    ]
  });

  if (!sale) throw new AppError("ERR_NO_SALE_FOUND", 404);
  if (sale.status === "cancelada") throw new AppError("ERR_SALE_ALREADY_CANCELLED");
  if (sale.status === "rascunho") throw new AppError("ERR_SALE_NOT_CLOSED");

  // Devolve o estoque de cada item.
  for (const item of sale.items || []) {
    const result = await MoveStockService({
      companyId,
      productId: item.productId,
      type: "entrada",
      quantity: numero(item.quantity),
      unitCost: numero(item.unitPrice) - numero(item.discount),
      reason: `Estorno venda PDV #${sale.id}`,
      userId: userId || null,
      saleId: sale.id
    });

    if (!result.ok) {
      logger.warn(
        `Estorno PDV ${sale.id}: falha ao devolver produto ${item.productId} (${result.motivo})`
      );
    }
  }

  // Lançamentos em aberto são removidos. Os já pagos ficam com descrição de estorno.
  const lancamentos = await FinancialEntry.findAll({
    where: { pdvSaleId: sale.id, companyId }
  });

  for (const entry of lancamentos) {
    if (!entry.paidAt) {
      await entry.destroy();
    } else {
      await entry.update({
        description: `ESTORNO — ${entry.description}`
      });
    }
  }

  await sale.update({ status: "cancelada" });

  return sale.reload({
    include: [
      { model: SaleItem, include: [{ model: Product }] },
      { model: SalePayment }
    ]
  });
};

export default CancelSaleService;
