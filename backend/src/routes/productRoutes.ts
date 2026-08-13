import express from "express";
import isAuth from "../middleware/isAuth";

import * as ProductController from "../controllers/ProductController";

const productRoutes = express.Router();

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
