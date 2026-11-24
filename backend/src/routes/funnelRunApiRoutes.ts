import express from "express";
import tokenAuth from "../middleware/tokenAuth";

import * as FunnelRunApiController from "../controllers/FunnelRunApiController";

const funnelRunApiRoutes = express.Router();

/*
 * Rotas que o AGENTE DE IA chama (token da conexão). Nada com parâmetro na URL: o tokenAuth sobrescreve
 * req.params com { whatsappId } — o id da execução vai no corpo.
 */
funnelRunApiRoutes.post("/api/funnel-runs/resultado-ligacao", tokenAuth, FunnelRunApiController.resultadoLigacao);

export default funnelRunApiRoutes;
