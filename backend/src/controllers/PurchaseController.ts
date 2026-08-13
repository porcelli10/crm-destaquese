import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  createPurchase,
  updatePurchase,
  showPurchase,
  listPurchases,
  deletePurchase,
  listSuppliers,
  createSupplier,
  updateSupplier
} from "../services/PurchaseServices/PurchaseServices";
import ReceivePurchaseService from "../services/PurchaseServices/ReceivePurchaseService";

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { status, searchParam, pageNumber } = req.query as any;
  return res.json(
    await listPurchases({
      companyId: req.user.companyId,
      status,
      searchParam,
      pageNumber
    })
  );
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  return res.json(await showPurchase(req.params.id, req.user.companyId));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const purchase = await createPurchase(
    req.body,
    req.user.companyId,
    Number(req.user.id)
  );
  return res.status(200).json(purchase);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  return res
    .status(200)
    .json(await updatePurchase(req.params.id, req.body, req.user.companyId));
};

/*
 * POST /purchases/:id/receive — dá entrada no estoque e recalcula o custo
 * médio. É o único ponto que transforma uma compra em mercadoria na
 * prateleira, e ele é irreversível de propósito: desfazer teria de estornar
 * movimentos já consumidos por O.S.
 */
export const receive = async (req: Request, res: Response): Promise<Response> => {
  const purchase = await ReceivePurchaseService({
    purchaseId: req.params.id,
    companyId: req.user.companyId,
    userId: Number(req.user.id)
  });

  return res.status(200).json(purchase);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await deletePurchase(req.params.id, req.user.companyId);
  return res.status(200).json({ message: "Compra removida" });
};

// ---- Fornecedores ----

export const suppliers = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { searchParam } = req.query as any;
  return res.json(
    await listSuppliers({ companyId: req.user.companyId, searchParam })
  );
};

export const storeSupplier = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res
    .status(200)
    .json(await createSupplier(req.body, req.user.companyId));
};

export const updateSupplierController = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res
    .status(200)
    .json(await updateSupplier(req.params.id, req.body, req.user.companyId));
};
