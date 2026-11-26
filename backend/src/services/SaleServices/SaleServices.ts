import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Sale from "../../models/Sale";
import SaleItem from "../../models/SaleItem";
import SalePayment from "../../models/SalePayment";
import Product from "../../models/Product";
import Contact from "../../models/Contact";
import User from "../../models/User";

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const incluir = [
  { model: SaleItem, include: [{ model: Product }] },
  { model: SalePayment },
  { model: Contact },
  { model: User, attributes: ["id", "name"] }
];

const exigirRascunho = (sale: Sale) => {
  if (sale.status !== "rascunho") {
    throw new AppError("ERR_SALE_NOT_DRAFT");
  }
};

const gravarItens = async (saleId: number, itens: any[] = []): Promise<number> => {
  await SaleItem.destroy({ where: { saleId } });

  const validos = itens.filter(item => item.productId);

  if (validos.length) {
    await SaleItem.bulkCreate(
      validos.map(item => ({
        saleId,
        productId: item.productId,
        quantity: numero(item.quantity) || 1,
        unitPrice: numero(item.unitPrice),
        discount: numero(item.discount)
      })) as any
    );
  }

  return validos.reduce((soma, item) => {
    const qty = numero(item.quantity) || 1;
    const price = numero(item.unitPrice);
    const disc = numero(item.discount);
    return soma + qty * price - qty * disc;
  }, 0);
};

const gravarPagamentos = async (saleId: number, pagamentos: any[] = []): Promise<void> => {
  await SalePayment.destroy({ where: { saleId } });

  const validos = pagamentos.filter(p => p.method && numero(p.amount) > 0);

  if (validos.length) {
    await SalePayment.bulkCreate(
      validos.map(p => ({
        saleId,
        method: p.method,
        amount: numero(p.amount),
        notes: p.notes || null
      })) as any
    );
  }
};

export const createSale = async (
  data: any,
  companyId: number,
  userId: number
): Promise<Sale> => {
  const totalItens = await (async () => {
    const sale = await Sale.create({
      companyId,
      userId,
      contactId: data.contactId || null,
      status: "rascunho",
      discount: numero(data.discount),
      notes: data.notes || null,
      totalValue: 0
    } as any);

    const totalItens = await gravarItens(sale.id, data.items || []);
    await gravarPagamentos(sale.id, data.payments || []);

    const total = Math.max(0, totalItens - numero(data.discount));
    await sale.update({ totalValue: total });

    return sale;
  })();

  return totalItens.reload({ include: incluir });
};

export const updateSale = async (
  id: number | string,
  data: any,
  companyId: number
): Promise<Sale> => {
  const sale = await Sale.findOne({ where: { id, companyId } });

  if (!sale) throw new AppError("ERR_NO_SALE_FOUND", 404);
  exigirRascunho(sale);

  const totalItens = await gravarItens(sale.id, data.items || []);
  await gravarPagamentos(sale.id, data.payments || []);

  const total = Math.max(0, totalItens - numero(data.discount));
  await sale.update({
    contactId: data.contactId ?? sale.contactId,
    discount: numero(data.discount),
    notes: data.notes ?? sale.notes,
    totalValue: total
  });

  return sale.reload({ include: incluir });
};

export const showSale = async (
  id: number | string,
  companyId: number
): Promise<Sale> => {
  const sale = await Sale.findOne({ where: { id, companyId }, include: incluir });
  if (!sale) throw new AppError("ERR_NO_SALE_FOUND", 404);
  return sale;
};

export const listSales = async ({
  companyId,
  status,
  searchParam,
  pageNumber = "1"
}: {
  companyId: number;
  status?: string;
  searchParam?: string;
  pageNumber?: string | number;
}): Promise<{ sales: Sale[]; count: number; hasMore: boolean }> => {
  const limit = 20;
  const offset = (Number(pageNumber) - 1) * limit;

  const where: any = { companyId };
  if (status) where.status = status;

  const { count, rows } = await Sale.findAndCountAll({
    where,
    include: [
      { model: SaleItem, include: [{ model: Product }] },
      { model: SalePayment },
      {
        model: Contact,
        where: searchParam
          ? { name: { [Op.iLike]: `%${searchParam}%` } }
          : undefined,
        required: !!searchParam
      },
      { model: User, attributes: ["id", "name"] }
    ],
    order: [["createdAt", "DESC"]],
    limit,
    offset,
    distinct: true
  });

  return { sales: rows, count, hasMore: offset + rows.length < count };
};

export const deleteSale = async (
  id: number | string,
  companyId: number
): Promise<void> => {
  const sale = await Sale.findOne({ where: { id, companyId } });
  if (!sale) throw new AppError("ERR_NO_SALE_FOUND", 404);
  exigirRascunho(sale);
  await sale.destroy();
};
