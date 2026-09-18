import express from "express";
import tokenAuth from "../middleware/tokenAuth";
import * as OsApiController from "../controllers/OsApiController";

const osApiRoutes = express.Router();

/*
 * A rota do AGENTE para as O.S. do CRM. Separada de `/api/service-orders`
 * (a consulta ao InforOS, em `maposRoutes`) de propósito: são duas
 * integrações, e a da RaphaTech não muda quando esta muda.
 */
osApiRoutes.get("/api/os", tokenAuth, OsApiController.consultarViaApi);

export default osApiRoutes;
