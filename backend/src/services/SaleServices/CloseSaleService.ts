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

const METODO_LABEL: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  cartao_debito: "Cartão Débito",
  cartao_credito: "Cartão Crédito",
  fiado: "Fiado",
  outros: "Outros"
};

interface Request {
  saleId: number | string;
  companyId: number;
  userId?: number | null;
}

/**
 * Finaliza a venda: baixa o estoque de cada item e cria um lançamento
 * financeiro por forma de pagamento.
 *
 * Venda já fechada não pode ser fechada de novo — igual à compra recebida.
 * Estornar exigiria reverter movimentos de estoque já consumidos, e esse
 * caminho não existe aqui de propósito.
 */
const CloseSaleService = async ({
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
  if (sale.status === "fechada") throw new AppError("ERR_SALE_ALREADY_CLOSED");
  if (sale.status === "cancelada") throw new AppError("ERR_SALE_CANCELLED");

  const itens = sale.items || [];
  if (!itens.length) throw new AppError("ERR_SALE_WITHOUT_ITEMS");

  const pagamentos = sale.payments || [];
  if (!pagamentos.length) throw new AppError("ERR_SALE_WITHOUT_PAYMENTS");

  // Baixa de estoque — itens de serviço são silenciosamente ignorados pelo MoveStockService.
  for (const item of itens) {
    const result = await MoveStockService({
      companyId,
      productId: item.productId,
      type: "saida",
      quantity: numero(item.quantity),
      unitCost: numero(item.unitPrice) - numero(item.discount),
      reason: `Venda PDV #${sale.id}`,
      userId: userId || null,
      saleId: sale.id
    });

    if (!result.ok) {
      logger.warn(
        `Venda PDV ${sale.id}: falha ao baixar produto ${item.productId} (${result.motivo})`
      );
    }
  }

  const hoje = new Date().toISOString().slice(0, 10);

  // Um lançamento financeiro por forma de pagamento.
  for (const pagamento of pagamentos) {
    const metodoLabel = METODO_LABEL[pagamento.method] || pagamento.method;
    await FinancialEntry.create({
      companyId,
      type: "receita",
      description: `Venda PDV #${sale.id} — ${metodoLabel}`,
      category: "Vendas PDV",
      amount: numero(pagamento.amount),
      dueDate: hoje,
      // Dinheiro, PIX e débito são recebidos na hora; crédito e fiado ficam em aberto.
      paidAt: ["dinheiro", "pix", "cartao_debito"].includes(pagamento.method) ? hoje : null,
      paymentMethod: pagamento.method,
      userId: userId || null,
      pdvSaleId: sale.id
    } as any);
  }

  await sale.update({ status: "fechada", closedAt: new Date() });

  return sale.reload({
    include: [
      { model: SaleItem, include: [{ model: Product }] },
      { model: SalePayment }
    ]
  });
};

export default CloseSaleService;
