import express from "express";
import isAuth from "../middleware/isAuth";

import * as GoogleAdsController from "../controllers/GoogleAdsController";

const googleAdsRoutes = express.Router();

googleAdsRoutes.get("/google-ads/status", isAuth, GoogleAdsController.status);

googleAdsRoutes.get(
  "/google-ads/auth-url",
  isAuth,
  GoogleAdsController.authUrl
);

/*
 * SEM `isAuth`, e tem de continuar assim: quem chega aqui é o navegador
 * redirecionado pelo Google, que não manda cabeçalho de sessão. A empresa vem
 * do `state` assinado.
 *
 * Este caminho é o que vai no "URI de redirecionamento autorizado" do Google
 * Cloud, sem barra no fim:
 *   https://api2.destaqueseagora.com.br/google-ads/callback
 */
googleAdsRoutes.get("/google-ads/callback", GoogleAdsController.callback);

googleAdsRoutes.get("/google-ads/accounts", isAuth, GoogleAdsController.contas);

googleAdsRoutes.get(
  "/google-ads/conversion-actions",
  isAuth,
  GoogleAdsController.acoes
);

googleAdsRoutes.post(
  "/google-ads/conversion-actions",
  isAuth,
  GoogleAdsController.criarAcao
);

googleAdsRoutes.put("/google-ads/config", isAuth, GoogleAdsController.escolher);

// Vínculo da conta com o MCC da agência: status e convite.
googleAdsRoutes.get("/google-ads/link", isAuth, GoogleAdsController.vinculo);
googleAdsRoutes.post("/google-ads/link", isAuth, GoogleAdsController.convite);

// O Google aceitou o último envio? (a Data Manager processa depois)
googleAdsRoutes.post(
  "/google-ads/last-upload/check",
  isAuth,
  GoogleAdsController.conferirEnvio
);

googleAdsRoutes.delete(
  "/google-ads",
  isAuth,
  GoogleAdsController.desconectar
);

export default googleAdsRoutes;
