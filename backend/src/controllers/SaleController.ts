import { Request, Response } from "express";
import AppError from "../errors/AppError";
import {
  createSale,
  updateSale,
  showSale,
  listSales,
  deleteSale
} from "../services/SaleServices/SaleServices";
import CloseSaleService from "../services/SaleServices/CloseSaleService";
import CancelSaleService from "../services/SaleServices/CancelSaleService";

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { status, searchParam, pageNumber } = req.query as any;
  return res.json(
    await listSales({
      companyId: req.user.companyId,
      status,
      searchParam,
      pageNumber
    })
  );
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  return res.json(await showSale(req.params.id, req.user.companyId));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const sale = await createSale(req.body, req.user.companyId, Number(req.user.id));
  return res.status(200).json(sale);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  return res.status(200).json(
    await updateSale(req.params.id, req.body, req.user.companyId)
  );
};

export const close = async (req: Request, res: Response): Promise<Response> => {
  const sale = await CloseSaleService({
    saleId: req.params.id,
    companyId: req.user.companyId,
    userId: Number(req.user.id)
  });
  return res.status(200).json(sale);
};

export const cancel = async (req: Request, res: Response): Promise<Response> => {
  const sale = await CancelSaleService({
    saleId: req.params.id,
    companyId: req.user.companyId,
    userId: Number(req.user.id)
  });
  return res.status(200).json(sale);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  await deleteSale(req.params.id, req.user.companyId);
  return res.status(200).json({ message: "Venda removida" });
};
