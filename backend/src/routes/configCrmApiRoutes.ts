import express from "express";
import tokenAuth from "../middleware/tokenAuth";
import * as ConfigCrmApiController from "../controllers/ConfigCrmApiController";

// 01/12/2026: configuração do CRM pela API externa (token da conexão) — ver services/TicketServices/ConfigCrmViaApiService.ts
const configCrmApiRoutes = express.Router();

configCrmApiRoutes.get("/api/config/crm", tokenAuth, ConfigCrmApiController.lerConfig);
configCrmApiRoutes.post("/api/config/volta-automatica", tokenAuth, ConfigCrmApiController.voltaAutomatica);
configCrmApiRoutes.post("/api/kanban/automations/texto", tokenAuth, ConfigCrmApiController.textoAutomacao);
configCrmApiRoutes.post("/api/tags/etiqueta", tokenAuth, ConfigCrmApiController.etiqueta);
configCrmApiRoutes.post("/api/config/mensagens-conexao", tokenAuth, ConfigCrmApiController.mensagensConexao);

export default configCrmApiRoutes;
