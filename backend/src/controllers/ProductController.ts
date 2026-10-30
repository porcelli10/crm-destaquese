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
import RemoverProdutosService from "../services/StockServices/RemoverProdutosService";
import { statusQueDaBaixa } from "../services/StockServices/ConsumeServiceOrderStockService";
import SearchProductsForAgentService from "../services/StockServices/SearchProductsForAgentService";

type IndexQuery = {
  searchParam?: string;
  category?: string;
  onlyActive?: string;
  belowMin?: string;
  onlyParts?: string;
  pageNumber?: string | number;
  pageSize?: string | number;
  productId?: string;
  serviceOrderId?: string;
};

const ehVerdadeiro = (valor?: string): boolean =>
  valor === "true" || valor === "1";

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    searchParam,
    category,
    onlyActive,
    belowMin,
    onlyParts,
    pageNumber,
    pageSize
  } = req.query as IndexQuery;

  const resultado = await listProducts({
    companyId,
    searchParam,
    category,
    onlyActive: ehVerdadeiro(onlyActive),
    belowMin: ehVerdadeiro(belowMin),
    onlyParts: ehVerdadeiro(onlyParts),
    pageNumber,
    pageSize
  });

  return res.json(resultado);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const product = await showProduct(req.params.id, companyId);
  return res.json(product);
};

/*
 * A quantidade do cadastro NÃO é gravada em `stock`: ela vira uma ENTRADA pelo
 * `MoveStockService`, o único caminho que muda saldo, para o extrato explicar
 * de onde veio o número. É conferida ANTES de criar o produto — um valor
 * inválido não pode deixar um produto cadastrado com saldo zero calado.
 */
export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const { initialStock } = req.body || {};

  const vazio =
    initialStock === undefined || initialStock === null || initialStock === "";
  const quantidade = vazio ? 0 : Number(initialStock);

  if (!Number.isFinite(quantidade) || quantidade < 0) {
    throw new AppError("ERR_STOCK_QUANTITY_MUST_BE_POSITIVE");
  }

  const product = await createProduct(req.body, companyId);

  if (quantidade > 0 && product.type !== "servico") {
    const custo = Number(product.costPrice);
    await MoveStockService({
      companyId,
      productId: product.id,
      type: "entrada",
      quantity: quantidade,
      unitCost: Number.isFinite(custo) && custo > 0 ? custo : null,
      reason: "Saldo inicial do cadastro",
      userId: Number(userId)
    });
    await product.reload();
  }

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

/*
 * POST /products/delete — apaga de verdade, um ou vários.
 *
 * A tela manda sempre uma LISTA, inclusive quando é um item só: assim existe
 * uma implementação única do que apagar leva junto. O `DELETE /products/:id`
 * acima continua sendo o DESATIVAR — é outra intenção, e não se perde.
 *
 * Só admin, mesma régua de desativar: some do catálogo para a equipe toda, e
 * aqui não tem volta.
 */
export const removeMany = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { companyId } = req.user;
  const resultado = await RemoverProdutosService({
    ids: req.body?.ids,
    companyId
  });

  return res.status(200).json(resultado);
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

/*
 * GET /api/products/search — consulta do agente de IA (API externa).
 *
 * Autenticacao por `tokenAuth`: o Bearer e o token da CONEXAO, e e ele que diz
 * de qual empresa e o catalogo. Mesmo desenho de /api/kanban/lead.
 *
 * ATENCAO: o `tokenAuth` SUBSTITUI o `req.params` inteiro por { whatsappId }.
 * Parametro na URL seria apagado antes de chegar aqui — por isso tudo vem da
 * query string, como nas outras rotas externas.
 */
export const searchViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { q, modelo, peca, quantidade, limit } = req.query as {
    q?: string;
    modelo?: string;
    peca?: string;
    quantidade?: string;
    limit?: string;
  };

  /*
   * O saldo exato agora vem POR PADRÃO, e `quantidade=false` é que o esconde.
   *
   * Era o contrário até 2026-08-18, para não expor posição de estoque. A régua
   * estava errada: quem recebe esta resposta é o agente da PRÓPRIA loja, não o
   * cliente — o que ele conta ao cliente é decisão do prompt dele. Sem o
   * número, o agente sabia que a peça existe e não sabia se dava para vender
   * uma ou quarenta.
   *
   * Quem quiser o comportamento antigo passa `quantidade=false`.
   */
  const produtos = await SearchProductsForAgentService({
    whatsappId,
    q,
    modelo,
    peca,
    quantidade: quantidade !== "false" && quantidade !== "0",
    limit: limit ? Number(limit) : undefined
  });

  return res.json({ products: produtos, count: produtos.length });
};
