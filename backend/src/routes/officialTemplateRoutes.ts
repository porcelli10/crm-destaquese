import { Router } from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import * as OfficialTemplateController from "../controllers/OfficialTemplateController";

const officialTemplateRoutes = Router();

// --- API externa (autenticada pelo token da conexão, não por JWT) ---
// Envio de template: inicia conversa mesmo com a janela de 24h fechada.
officialTemplateRoutes.post(
  "/api/message-template/send",
  tokenAuth,
  OfficialTemplateController.sendExternal
);

officialTemplateRoutes.get(
  "/api/message-template",
  tokenAuth,
  OfficialTemplateController.listExternal
);

officialTemplateRoutes.get(
  "/official-connections",
  isAuth,
  OfficialTemplateController.connections
);

officialTemplateRoutes.post(
  "/official-templates/send-to",
  isAuth,
  OfficialTemplateController.sendTo
);

officialTemplateRoutes.post(
  "/official-templates/create",
  isAuth,
  OfficialTemplateController.create
);

officialTemplateRoutes.get(
  "/official-templates/:whatsappId",
  isAuth,
  OfficialTemplateController.index
);

officialTemplateRoutes.post(
  "/official-templates/:whatsappId/sync",
  isAuth,
  OfficialTemplateController.sync
);

officialTemplateRoutes.post(
  "/official-templates/:ticketId/send",
  isAuth,
  OfficialTemplateController.send
);

export default officialTemplateRoutes;
