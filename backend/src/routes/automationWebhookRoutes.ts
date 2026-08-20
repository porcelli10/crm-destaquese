import express from "express";
import isAuth from "../middleware/isAuth";

import * as AutomationWebhookController from "../controllers/AutomationWebhookController";

const automationWebhookRoutes = express.Router();

automationWebhookRoutes.get(
  "/automation-webhooks",
  isAuth,
  AutomationWebhookController.index
);

// PUT e não POST: a tela manda a lista INTEIRA, que substitui a anterior. Ver
// `SaveAutomationWebhooksService` para o porquê de substituir em vez de
// reconciliar linha a linha.
automationWebhookRoutes.put(
  "/automation-webhooks",
  isAuth,
  AutomationWebhookController.update
);

export default automationWebhookRoutes;
