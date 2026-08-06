import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as InstagramConnectController from "../controllers/InstagramConnectController";

const instagramRoutes = Router();

// Conexão da conta do Instagram (Instagram API com Instagram Login).
// O webhook de RECEBIMENTO não fica aqui: ele é a callback URL única do app,
// em /webhooks (ver OfficialWebhookController).

instagramRoutes.get(
  "/instagram/config",
  isAuth,
  InstagramConnectController.config
);

// URL da tela de consentimento, para o frontend abrir num popup. Só admin.
instagramRoutes.get(
  "/instagram/auth-url",
  isAuth,
  InstagramConnectController.authUrl
);

/**
 * SEM isAuth, e tem de continuar assim: quem chega aqui é o navegador
 * redirecionado pelo Instagram, que não manda o cabeçalho de sessão. A empresa
 * vem do `state` assinado — é ele que faz o papel da autenticação nesta rota.
 *
 * Este caminho é o que vai no "OAuth redirect URI" do produto Instagram, exato
 * e sem barra no fim.
 */
instagramRoutes.get(
  "/instagram/callback",
  InstagramConnectController.callback
);

export default instagramRoutes;
