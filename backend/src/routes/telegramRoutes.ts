import { Router } from "express";
import * as TelegramWebhookController from "../controllers/TelegramWebhookController";

const telegramRoutes = Router();

// Webhook do Telegram. SEM isAuth e tem de continuar assim: quem chama é o
// servidor do Telegram. A autenticação é o secret_token por conexão.
telegramRoutes.post(
  "/telegram/webhook/:whatsappId",
  TelegramWebhookController.receber
);

export default telegramRoutes;
