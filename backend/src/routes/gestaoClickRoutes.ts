import express from "express";

import isAuth from "../middleware/isAuth";
import * as GestaoClickController from "../controllers/GestaoClickController";

/*
 * A configuração do GestãoClick, no painel. O agente não tem rota própria: ele
 * consulta O.S. pela `/api/os`, que despacha para cá quando a loja escolhe o
 * GestãoClick, e o cadastro do lead é feito pelo próprio CRM.
 */
const gestaoClickRoutes = express.Router();

gestaoClickRoutes.get("/gestaoclick-integration", isAuth, GestaoClickController.index);
gestaoClickRoutes.put("/gestaoclick-integration", isAuth, GestaoClickController.update);
gestaoClickRoutes.delete("/gestaoclick-integration", isAuth, GestaoClickController.remove);
gestaoClickRoutes.get("/gestaoclick-integration/opcoes", isAuth, GestaoClickController.opcoes);
gestaoClickRoutes.post("/gestaoclick-integration/test", isAuth, GestaoClickController.test);

export default gestaoClickRoutes;
