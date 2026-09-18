import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import * as OsApiController from "../controllers/OsApiController";

const osApiRoutes = express.Router();

/*
 * A rota do AGENTE para consultar O.S. — a única que ele precisa conhecer.
 * Onde ela procura (CRM ou InforOS) é escolha da empresa. Separada de
 * `/api/service-orders` (a consulta direta ao InforOS, em `maposRoutes`),
 * que continua existindo e intocada para quem já a chama.
 */
osApiRoutes.get("/api/os", tokenAuth, OsApiController.consultarViaApi);

/* A escolha da fonte, no painel. Só admin. */
osApiRoutes.get("/os-consulta/fonte", isAuth, OsApiController.fonte);
osApiRoutes.put("/os-consulta/fonte", isAuth, OsApiController.gravarFonte);

export default osApiRoutes;
