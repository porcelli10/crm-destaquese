import { Router } from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";
import tokenAuth from "../middleware/tokenAuth";
import * as OfficialTemplateController from "../controllers/OfficialTemplateController";

const officialTemplateRoutes = Router();
const upload = multer(uploadConfig);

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

officialTemplateRoutes.post(
  "/api/message-template/sync",
  tokenAuth,
  OfficialTemplateController.syncExternal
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

// Sobe a AMOSTRA do cabeçalho (foto/vídeo/PDF) e devolve o handle da Meta.
// Antes de "/official-templates/:whatsappId", senão "upload-sample" viraria um id.
officialTemplateRoutes.post(
  "/official-templates/upload-sample",
  isAuth,
  upload.single("file"),
  OfficialTemplateController.uploadSample
);

officialTemplateRoutes.post(
  "/official-templates/create",
  isAuth,
  OfficialTemplateController.create
);

officialTemplateRoutes.put(
  "/official-templates/:whatsappId/edit/:templateId",
  isAuth,
  OfficialTemplateController.edit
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
