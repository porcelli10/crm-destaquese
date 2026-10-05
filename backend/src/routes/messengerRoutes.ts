import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as MessengerConnectController from "../controllers/MessengerConnectController";

const messengerRoutes = Router();

// Conexão da Página do Facebook. O webhook de RECEBIMENTO não fica aqui: ele é
// a callback URL única do app, em /webhooks (object "page").

messengerRoutes.get(
  "/messenger/config",
  isAuth,
  MessengerConnectController.config
);

// URL da tela de consentimento, para o frontend abrir num popup. Só admin.
messengerRoutes.get(
  "/messenger/auth-url",
  isAuth,
  MessengerConnectController.authUrl
);

/**
 * SEM isAuth, e tem de continuar assim: quem chega aqui é o navegador
 * redirecionado pelo Facebook. Este caminho exato vai em Facebook Login →
 * "Valid OAuth redirect URIs".
 */
messengerRoutes.get(
  "/messenger/callback",
  MessengerConnectController.callback
);

export default messengerRoutes;
