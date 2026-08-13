import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  createEntry,
  updateEntry,
  deleteEntry,
  settleEntry,
  listEntries,
  summary
} from "../services/FinancialServices/FinancialEntryServices";
import DreService from "../services/FinancialServices/DreService";
import AppErrorDre from "../errors/AppError";

type Query = {
  type?: string;
  situation?: string;
  category?: string;
  searchParam?: string;
  dateFrom?: string;
  dateTo?: string;
  pageNumber?: string;
};

const filtro = (req: Request) => {
  const { type, situation, category, searchParam, dateFrom, dateTo, pageNumber } =
    req.query as Query;
  return {
    companyId: req.user.companyId,
    type,
    situation,
    category,
    searchParam,
    dateFrom,
    dateTo,
    pageNumber
  };
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  return res.json(await listEntries(filtro(req)));
};

// GET /finance/summary — os quatro números do período, do MESMO filtro da lista
export const overview = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res.json(await summary(filtro(req)));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const entry = await createEntry(
    req.body,
    req.user.companyId,
    Number(req.user.id)
  );
  return res.status(200).json(entry);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const entry = await updateEntry(req.params.id, req.body, req.user.companyId);
  return res.status(200).json(entry);
};

// PUT /finance/:id/settle — baixa (ou desfaz) o pagamento
export const settle = async (req: Request, res: Response): Promise<Response> => {
  const { paidAt, paymentMethod } = req.body;
  const entry = await settleEntry(
    req.params.id,
    req.user.companyId,
    paidAt ?? null,
    paymentMethod
  );
  return res.status(200).json(entry);
};

// Apagar dinheiro é estrutural: só admin.
export const remove = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await deleteEntry(req.params.id, req.user.companyId);
  return res.status(200).json({ message: "Lançamento removido" });
};

/*
 * GET /finance/dre — receitas e despesas por categoria, com comparacao.
 *
 * Admin: para onde foi o dinheiro da loja nao e numero para a equipe toda ver,
 * mesma regua do Dashboard, Relatorios e Margem.
 */
export const dre = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppErrorDre("ERR_NO_PERMISSION", 403);
  }

  const { dateFrom, dateTo, regime } = req.query as any;

  if (!dateFrom || !dateTo) {
    throw new AppErrorDre("ERR_DRE_PERIOD_REQUIRED");
  }

  return res.json(
    await DreService({ companyId: req.user.companyId, dateFrom, dateTo, regime })
  );
};
