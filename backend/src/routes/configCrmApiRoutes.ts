import express from "express";
import tokenAuth from "../middleware/tokenAuth";
import * as ConfigCrmApiController from "../controllers/ConfigCrmApiController";
import * as ComunicadosApiController from "../controllers/ComunicadosApiController";

// 01/12/2026: configuração do CRM pela API externa (token da conexão) — ver services/TicketServices/ConfigCrmViaApiService.ts
const configCrmApiRoutes = express.Router();

configCrmApiRoutes.get("/api/config/crm", tokenAuth, ConfigCrmApiController.lerConfig);
configCrmApiRoutes.post("/api/config/volta-automatica", tokenAuth, ConfigCrmApiController.voltaAutomatica);
configCrmApiRoutes.post("/api/kanban/automations/texto", tokenAuth, ConfigCrmApiController.textoAutomacao);
configCrmApiRoutes.post("/api/tags/etiqueta", tokenAuth, ConfigCrmApiController.etiqueta);
configCrmApiRoutes.post("/api/config/mensagens-conexao", tokenAuth, ConfigCrmApiController.mensagensConexao);

// 01/12/2026: novidades do CRM aprovadas (só conexão da Empresa 1) — o Rafael vira task para o Fellipe
configCrmApiRoutes.get("/api/comunicados", tokenAuth, ComunicadosApiController.listarAprovados);

export default configCrmApiRoutes;
