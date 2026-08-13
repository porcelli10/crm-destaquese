import { Op } from "sequelize";
import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Purchase from "../../models/Purchase";
import PurchaseItem from "../../models/PurchaseItem";
import Product from "../../models/Product";
import Supplier from "../../models/Supplier";

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const incluir = [
  { model: PurchaseItem, include: [{ model: Product }] },
  { model: Supplier }
];

const schema = Yup.object().shape({
  supplierId: Yup.number().nullable()
});

/**
 * Compra recebida vira histórico: mexer nela depois desalinharia o estoque que
 * já entrou. Só rascunho é editável, e é por isso que o recebimento é um passo
 * separado da criação.
 */
const exigirRascunho = (purchase: Purchase) => {
  if (purchase.status === "recebida") {
    throw new AppError("ERR_PURCHASE_ALREADY_RECEIVED");
  }
};

const gravarItens = async (
  purchaseId: number,
  itens: any[] = []
): Promise<number> => {
  await PurchaseItem.destroy({ where: { purchaseId } });

  const validos = itens.filter(item => item.productId);

  if (validos.length) {
    await PurchaseItem.bulkCreate(
      validos.map(item => ({
        purchaseId,
        productId: item.productId,
        quantity: numero(item.quantity) || 1,
        unitCost: numero(item.unitCost)
      })) as any
    );
  }

  return validos.reduce(
    (soma, item) => soma + (numero(item.quantity) || 1) * numero(item.unitCost),
    0
  );
};

export const createPurchase = async (
  data: any,
  companyId: number,
  userId?: number
): Promise<Purchase> => {
  await schema.validate(data);

  const purchase = await Purchase.create({
    companyId,
    supplierId: data.supplierId || null,
    invoiceNumber: data.invoiceNumber || null,
    freight: numero(data.freight),
    notes: data.notes || null,
    status: "rascunho",
    userId: userId || null
  } as any);

  const valorItens = await gravarItens(purchase.id, data.items);

  await purchase.update({ totalValue: valorItens + numero(data.freight) });

  return purchase.reload({ include: incluir });
};

export const updatePurchase = async (
  id: string | number,
  data: any,
  companyId: number
): Promise<Purchase> => {
  const purchase = await Purchase.findOne({ where: { id, companyId } });

  if (!purchase) throw new AppError("ERR_NO_PURCHASE_FOUND", 404);

  exigirRascunho(purchase);

  await purchase.update({
    supplierId: data.supplierId === undefined ? purchase.supplierId : data.supplierId || null,
    invoiceNumber: data.invoiceNumber ?? purchase.invoiceNumber,
    freight: data.freight === undefined ? purchase.freight : numero(data.freight),
    notes: data.notes ?? purchase.notes
  });

  let valorItens = 0;

  if (data.items !== undefined) {
    valorItens = await gravarItens(purchase.id, data.items);
  } else {
    const atuais = await PurchaseItem.findAll({ where: { purchaseId: purchase.id } });
    valorItens = atuais.reduce(
      (soma, item) => soma + numero(item.quantity) * numero(item.unitCost),
      0
    );
  }

  await purchase.update({ totalValue: valorItens + numero(purchase.freight) });

  return purchase.reload({ include: incluir });
};

export const showPurchase = async (
  id: string | number,
  companyId: number
): Promise<Purchase> => {
  const purchase = await Purchase.findOne({
    where: { id, companyId },
    include: incluir
  });

  if (!purchase) throw new AppError("ERR_NO_PURCHASE_FOUND", 404);

  return purchase;
};

export const listPurchases = async ({
  companyId,
  status,
  searchParam,
  pageNumber = 1
}: {
  companyId: number;
  status?: string;
  searchParam?: string;
  pageNumber?: string | number;
}) => {
  const where: any = { companyId };

  if (status) where.status = status;

  if (searchParam) {
    const termo = `%${String(searchParam).toLowerCase().trim()}%`;
    where[Op.or] = [
      { invoiceNumber: { [Op.iLike]: termo } },
      { notes: { [Op.iLike]: termo } }
    ];
  }

  const limit = 20;
  const offset = limit * (Number(pageNumber) - 1);

  const { count, rows: purchases } = await Purchase.findAndCountAll({
    where,
    limit,
    offset,
    distinct: true,
    order: [["id", "DESC"]],
    include: incluir
  });

  return { purchases, count, hasMore: count > offset + purchases.length };
};

export const deletePurchase = async (
  id: string | number,
  companyId: number
): Promise<void> => {
  const purchase = await Purchase.findOne({ where: { id, companyId } });

  if (!purchase) throw new AppError("ERR_NO_PURCHASE_FOUND", 404);

  // Apagar compra recebida deixaria no estoque uma entrada sem origem.
  exigirRascunho(purchase);

  await purchase.destroy();
};

// ---- Fornecedores ----

export const listSuppliers = async ({
  companyId,
  searchParam
}: {
  companyId: number;
  searchParam?: string;
}) => {
  const where: any = { companyId };

  if (searchParam) {
    const termo = `%${String(searchParam).toLowerCase().trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: termo } },
      { document: { [Op.iLike]: termo } }
    ];
  }

  return Supplier.findAll({ where, order: [["name", "ASC"]] });
};

export const createSupplier = async (
  data: any,
  companyId: number
): Promise<Supplier> => {
  if (!data.name || String(data.name).trim().length < 2) {
    throw new AppError("ERR_SUPPLIER_NAME_REQUIRED");
  }

  return Supplier.create({ ...data, companyId } as any);
};

export const updateSupplier = async (
  id: string | number,
  data: any,
  companyId: number
): Promise<Supplier> => {
  const supplier = await Supplier.findOne({ where: { id, companyId } });

  if (!supplier) throw new AppError("ERR_NO_SUPPLIER_FOUND", 404);

  await supplier.update(data);

  return supplier.reload();
};
