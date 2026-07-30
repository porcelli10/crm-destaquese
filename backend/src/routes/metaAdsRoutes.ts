import express from "express";
import isAuth from "../middleware/isAuth";

import * as MetaAdsController from "../controllers/MetaAdsController";

const metaAdsRoutes = express.Router();

// Contas de anúncios já vinculadas a empresas.
metaAdsRoutes.get("/meta-ads/accounts", isAuth, MetaAdsController.index);

// Cola o token, valida na Meta e devolve as contas que ele enxerga.
metaAdsRoutes.post("/meta-ads/connect", isAuth, MetaAdsController.conectar);

// Autorizacao pelo popup do Facebook (Login para Empresas).
metaAdsRoutes.post("/meta-ads/oauth", isAuth, MetaAdsController.oauth);

// Relista as contas de um token já guardado (o cliente ganhou acesso a uma
// conta nova e não precisa colar o token de novo).
metaAdsRoutes.get(
  "/meta-ads/credentials/:credentialId/accounts",
  isAuth,
  MetaAdsController.contasDaCredencial
);

metaAdsRoutes.post("/meta-ads/accounts", isAuth, MetaAdsController.vincular);

metaAdsRoutes.delete(
  "/meta-ads/accounts/:id",
  isAuth,
  MetaAdsController.remove
);

export default metaAdsRoutes;
