import AppError from "../../errors/AppError";
import Purchase from "../../models/Purchase";
import PurchaseItem from "../../models/PurchaseItem";
import Product from "../../models/Product";
import MoveStockService from "../StockServices/MoveStockService";
import { logger } from "../../utils/logger";

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Recalcula o custo médio ponderado de um produto após uma entrada.
 *
 *     novoMedio = (saldoAntes * medioAtual + qtd * custoDaCompra)
 *                 / (saldoAntes + qtd)
 *
 * Sem o médio, a margem sai errada toda vez que o fornecedor muda de preço: o
 * lojista compra a tela por 90, depois por 130, e segue achando que lucra como
 * no primeiro lote.
 *
 * **O saldo ANTES é o denominador certo, não o depois.** Usar o saldo já
 * somado misturaria a quantidade nova dos dois lados da conta e puxaria o
 * médio para o custo da última compra.
 *
 * Saldo antes negativo (peça que saiu sem ter entrado) faria a média explodir
 * ou inverter de sinal — nesse caso o custo da compra vira o médio, que é a
 * única informação confiável que existe ali.
 */
export const calcularCustoMedio = (
  saldoAntes: number,
  medioAtual: number,
  quantidade: number,
  custoUnitario: number
): number => {
  const base = numero(saldoAntes);
  const qtd = numero(quantidade);

  if (qtd <= 0) return numero(medioAtual);
  if (base <= 0) return numero(custoUnitario);

  const total = base * numero(medioAtual) + qtd * numero(custoUnitario);
  const medio = total / (base + qtd);

  return Math.round(medio * 100) / 100;
};

interface Request {
  purchaseId: number | string;
  companyId: number;
  userId?: number | null;
}

/**
 * Dá entrada na compra: soma o estoque de cada item e atualiza o custo médio.
 *
 * Só compra em `rascunho` pode ser recebida. Receber duas vezes somaria a
 * mercadoria em dobro — e é o tipo de erro que só aparece na contagem física,
 * meses depois.
 *
 * O frete é rateado no custo por VALOR, não por quantidade: um lote com uma
 * placa cara e vinte parafusos não tem o mesmo frete por peça.
 */
const ReceivePurchaseService = async ({
  purchaseId,
  companyId,
  userId
}: Request): Promise<Purchase> => {
  const purchase = await Purchase.findOne({
    where: { id: purchaseId, companyId },
    include: [{ model: PurchaseItem, include: [{ model: Product }] }]
  });

  if (!purchase) {
    throw new AppError("ERR_NO_PURCHASE_FOUND", 404);
  }

  if (purchase.status === "recebida") {
    throw new AppError("ERR_PURCHASE_ALREADY_RECEIVED");
  }

  const itens = purchase.items || [];

  if (!itens.length) {
    throw new AppError("ERR_PURCHASE_WITHOUT_ITEMS");
  }

  const valorDosItens = itens.reduce(
    (soma, item) => soma + numero(item.quantity) * numero(item.unitCost),
    0
  );
  const frete = numero(purchase.freight);

  for (const item of itens) {
    const valorDoItem = numero(item.quantity) * numero(item.unitCost);

    // Rateio por valor. Nota sem valor (tudo a custo zero) não rateia nada.
    const freteDoItem =
      valorDosItens > 0 ? (frete * valorDoItem) / valorDosItens : 0;

    const custoUnitarioReal =
      numero(item.quantity) > 0
        ? (valorDoItem + freteDoItem) / numero(item.quantity)
        : numero(item.unitCost);

    // eslint-disable-next-line no-await-in-loop
    const produto = await Product.findOne({
      where: { id: item.productId, companyId }
    });

    if (!produto) {
      logger.warn(
        `Compra ${purchase.id}: produto ${item.productId} nao encontrado; item ignorado`
      );
      // eslint-disable-next-line no-continue
      continue;
    }

    const saldoAntes = numero(produto.stock);

    // eslint-disable-next-line no-await-in-loop
    const resultado = await MoveStockService({
      companyId,
      productId: item.productId,
      type: "entrada",
      quantity: numero(item.quantity),
      unitCost: Math.round(custoUnitarioReal * 100) / 100,
      reason: `Compra ${purchase.invoiceNumber || `#${purchase.id}`}`,
      userId: userId || null,
      purchaseId: purchase.id
    });

    if (!resultado.ok) {
      logger.warn(
        `Compra ${purchase.id}: falha ao dar entrada no produto ${item.productId} (${resultado.motivo})`
      );
      // eslint-disable-next-line no-continue
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    await produto.update({
      avgCost: calcularCustoMedio(
        saldoAntes,
        produto.avgCost,
        numero(item.quantity),
        custoUnitarioReal
      )
    });
  }

  await purchase.update({
    status: "recebida",
    receivedAt: new Date(),
    totalValue: valorDosItens + frete
  });

  return purchase.reload({
    include: [{ model: PurchaseItem, include: [{ model: Product }] }]
  });
};

export default ReceivePurchaseService;
