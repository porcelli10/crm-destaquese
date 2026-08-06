import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as InstagramConnectController from "../controllers/InstagramConnectController";

const instagramRoutes = Router();

// Conexão da conta do Instagram (Facebook Login for Business).
// O webhook de recebimento NÃO fica aqui: ele é a callback URL única do app,
// em /webhooks (ver OfficialWebhookController).
instagramRoutes.post(
  "/instagram/accounts",
  isAuth,
  InstagramConnectController.accounts
);

instagramRoutes.post(
  "/instagram/subscribe",
  isAuth,
  InstagramConnectController.subscribe
);

export default instagramRoutes;
