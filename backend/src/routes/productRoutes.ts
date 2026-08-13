import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";

import * as ProductController from "../controllers/ProductController";

const productRoutes = express.Router();

/*
 * API externa: consulta de produtos pelo agente de IA.
 *
 * Autenticacao pelo token da CONEXAO (Bearer), como /api/kanban/lead — nao
 * pela sessao do painel. Vem antes de tudo por clareza: o prefixo /api marca
 * o que e falado de fora.
 *
 * SO LEITURA. O agente nao movimenta estoque: um modelo que erra a quantidade
 * corromperia o saldo em silencio, e a baixa ja acontece pela O.S.
 */
productRoutes.get("/api/products/search", tokenAuth, ProductController.searchViaApi);

/*
 * As rotas com nome fixo vêm ANTES de "/products/:id" — senão "movements" e
 * "stock-settings" entram como id e caem no show. Mesma armadilha já
 * documentada em "notifications", "logo" e "board" nas O.S.
 */
productRoutes.get(
  "/products/movements",
  isAuth,
  ProductController.movements
);

productRoutes.get(
  "/products/stock-settings",
  isAuth,
  ProductController.stockSettings
);

productRoutes.get("/products", isAuth, ProductController.index);

productRoutes.post("/products", isAuth, ProductController.store);

productRoutes.get("/products/:id", isAuth, ProductController.show);

productRoutes.put("/products/:id", isAuth, ProductController.update);

// Desativa (não apaga) — só admin, verificado no controller.
productRoutes.delete("/products/:id", isAuth, ProductController.remove);

productRoutes.post(
  "/products/:id/movements",
  isAuth,
  ProductController.move
);

export default productRoutes;
