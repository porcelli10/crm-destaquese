import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  createProduct,
  updateProduct,
  showProduct,
  listProducts,
  deactivateProduct,
  listMovements
} from "../services/StockServices/ProductServices";
import MoveStockService from "../services/StockServices/MoveStockService";
import { statusQueDaBaixa } from "../services/StockServices/ConsumeServiceOrderStockService";

type IndexQuery = {
  searchParam?: string;
  category?: string;
  onlyActive?: string;
  belowMin?: string;
  pageNumber?: string | number;
  productId?: string;
  serviceOrderId?: string;
};

const ehVerdadeiro = (valor?: string): boolean =>
  valor === "true" || valor === "1";

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { searchParam, category, onlyActive, belowMin, pageNumber } =
    req.query as IndexQuery;

  const resultado = await listProducts({
    companyId,
    searchParam,
    category,
    onlyActive: ehVerdadeiro(onlyActive),
    belowMin: ehVerdadeiro(belowMin),
    pageNumber
  });

  return res.json(resultado);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const product = await showProduct(req.params.id, companyId);
  return res.json(product);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const product = await createProduct(req.body, companyId);
  return res.status(200).json(product);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const product = await updateProduct(req.params.id, req.body, companyId);
  return res.status(200).json(product);
};

/*
 * Desativar é estrutural (some do catálogo para a equipe toda), então segue a
 * mesma régua de excluir uma O.S.: só admin.
 */
export const remove = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { companyId } = req.user;
  const product = await deactivateProduct(req.params.id, companyId);

  return res.status(200).json(product);
};

// POST /products/:id/movements — entrada, saída ou ajuste de contagem
export const move = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const { type, quantity, unitCost, reason } = req.body;

  const resultado = await MoveStockService({
    companyId,
    productId: Number(req.params.id),
    type,
    quantity,
    unitCost,
    reason,
    userId: Number(userId)
    // `permitirNegativo` NÃO é exposto na API de propósito: quem digita o
    // número está afirmando que contou. Só a baixa automática da O.S. usa.
  });

  if (!resultado.ok) {
    const status = resultado.motivo === "produto_nao_encontrado" ? 404 : 400;
    throw new AppError(`ERR_STOCK_${String(resultado.motivo).toUpperCase()}`, status);
  }

  return res.status(200).json(resultado);
};

export const movements = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { productId, serviceOrderId, pageNumber } = req.query as IndexQuery;

  const resultado = await listMovements({
    companyId,
    productId,
    serviceOrderId,
    pageNumber
  });

  return res.json(resultado);
};

// GET /products/stock-settings — em que status a O.S. baixa o estoque
export const stockSettings = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const status = await statusQueDaBaixa(companyId);

  return res.json({ consumeOnStatus: status });
};
