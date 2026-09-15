import express from "express";

import isAuth from "../middleware/isAuth";
import * as ApiTokenController from "../controllers/ApiTokenController";

const apiTokenRoutes = express.Router();

/*
 * Prefixo próprio (`/api-tokens`), com hífen: `/api/...` é o espaço das rotas
 * EXTERNAS, autenticadas pelo token — e estas são as rotas do PAINEL que
 * criam esses tokens, autenticadas pela sessão. Misturar os dois prefixos
 * faria um `GET /api/tokens` parecer uma rota externa que lista credenciais.
 */
apiTokenRoutes.get("/api-tokens", isAuth, ApiTokenController.index);
apiTokenRoutes.post("/api-tokens", isAuth, ApiTokenController.store);
apiTokenRoutes.delete("/api-tokens/:id", isAuth, ApiTokenController.remove);

export default apiTokenRoutes;
