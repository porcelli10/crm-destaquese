import express from "express";
import tokenAuth from "../middleware/tokenAuth";

import * as TaskApiController from "../controllers/TaskApiController";

const taskApiRoutes = express.Router();

/*
 * Tarefas e cards parados pela API externa (Bearer = token da CONEXÃO), para o
 * assistente do gestor do agente. Nomes fixos (`/responsaveis`, `/concluir`)
 * antes de tudo — e nada com parâmetro na URL: `tokenAuth` substitui o
 * `req.params` inteiro.
 */
taskApiRoutes.get("/api/tasks/responsaveis", tokenAuth, TaskApiController.responsaveis);
taskApiRoutes.post("/api/tasks/concluir", tokenAuth, TaskApiController.concluir);
taskApiRoutes.get("/api/tasks", tokenAuth, TaskApiController.index);
taskApiRoutes.post("/api/tasks", tokenAuth, TaskApiController.store);
taskApiRoutes.get("/api/kanban/stale", tokenAuth, TaskApiController.parados);

export default taskApiRoutes;
