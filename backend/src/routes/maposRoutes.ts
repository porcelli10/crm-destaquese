import express from "express";

import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import * as MaposController from "../controllers/MaposController";

const maposRoutes = express.Router();

/*
 * A rota do AGENTE. `tokenAuth` = Bearer com o token da conexão, como
 * `/api/products/search` — a empresa sai da conexão, nunca da query string.
 */
maposRoutes.get(
  "/api/service-orders",
  tokenAuth,
  MaposController.consultarViaApi
);

/* A configuração, no painel. Só admin, inclusive para ler: aqui aparece o
   e-mail de acesso ao sistema da loja. */
maposRoutes.get("/mapos-integration", isAuth, MaposController.index);
maposRoutes.put("/mapos-integration", isAuth, MaposController.update);
maposRoutes.delete("/mapos-integration", isAuth, MaposController.remove);
maposRoutes.post("/mapos-integration/test", isAuth, MaposController.test);

export default maposRoutes;
