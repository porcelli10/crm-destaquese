import express from "express";
import isAuth from "../middleware/isAuth";

import * as WhatsAppController from "../controllers/WhatsAppController";

const whatsappRoutes = express.Router();

whatsappRoutes.get("/whatsapp/", isAuth, WhatsAppController.index);

whatsappRoutes.post("/whatsapp/", isAuth, WhatsAppController.store);

whatsappRoutes.get("/whatsapp/:whatsappId", isAuth, WhatsAppController.show);

whatsappRoutes.put("/whatsapp/:whatsappId", isAuth, WhatsAppController.update);

whatsappRoutes.delete(
  "/whatsapp/:whatsappId",
  isAuth,
  WhatsAppController.remove
);

// Importação do histórico do app (Coexistência). Não colidem com
// "/whatsapp/:whatsappId" porque têm um segmento a mais.
whatsappRoutes.get(
  "/whatsapp/:whatsappId/history-sync",
  isAuth,
  WhatsAppController.historySyncState
);

whatsappRoutes.post(
  "/whatsapp/:whatsappId/history-sync",
  isAuth,
  WhatsAppController.requestHistorySync
);

export default whatsappRoutes;
