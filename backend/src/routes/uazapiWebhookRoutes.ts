import { Router } from "express";
import * as UazapiWebhookController from "../controllers/UazapiWebhookController";

const uazapiWebhookRoutes = Router();

// Montado em "/uazapi-webhook" pelo routes/index.ts.
// A URL registrada automaticamente na instância do uazapi inclui o id da
// conexão: POST /uazapi-webhook/:whatsappId
uazapiWebhookRoutes.post("/:whatsappId", UazapiWebhookController.webHook);

export default uazapiWebhookRoutes;
