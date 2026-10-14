import express from "express";
import isAuth from "../middleware/isAuth";

import * as MetaAdsController from "../controllers/MetaAdsController";

const metaAdsRoutes = express.Router();

// Contas de anúncios já vinculadas a empresas.
metaAdsRoutes.get("/meta-ads/accounts", isAuth, MetaAdsController.index);

// Os públicos personalizados da conta, para o seletor da automação do Kanban.
// Declarada ANTES de qualquer rota com parâmetro para "custom-audiences" não
// virar um id — a armadilha de "notifications", "logo", "board" e "painel".
metaAdsRoutes.get(
  "/meta-ads/custom-audiences",
  isAuth,
  MetaAdsController.customAudiences
);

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

// Destino das conversões: dataset (pixel) + token do Gerenciador de Eventos.
// Declaradas ANTES de nada com ":id" nesse prefixo — "conversion-config" não
// pode virar um id.
metaAdsRoutes.get(
  "/meta-ads/conversion-config",
  isAuth,
  MetaAdsController.conversionConfig
);

metaAdsRoutes.put(
  "/meta-ads/conversion-config",
  isAuth,
  MetaAdsController.saveConversionConfig
);

metaAdsRoutes.post(
  "/meta-ads/conversion-config/test",
  isAuth,
  MetaAdsController.testConversionConfig
);

// Vários destinos por empresa (14/10/2026): lista, cria (POST), edita e remove
// por id. As rotas sem id acima continuam valendo para o primeiro destino —
// bundle antigo em cache não pode quebrar.
metaAdsRoutes.get("/meta-ads/conversion-configs", isAuth, MetaAdsController.conversionConfigs);
metaAdsRoutes.post("/meta-ads/conversion-configs", isAuth, MetaAdsController.saveConversionConfig);
metaAdsRoutes.post("/meta-ads/conversion-configs/test", isAuth, MetaAdsController.testConversionConfig);
metaAdsRoutes.put("/meta-ads/conversion-configs/:id", isAuth, MetaAdsController.saveConversionConfig);
metaAdsRoutes.post("/meta-ads/conversion-configs/:id/test", isAuth, MetaAdsController.testConversionConfig);
metaAdsRoutes.delete("/meta-ads/conversion-configs/:id", isAuth, MetaAdsController.removeConversionConfig);

// Registro de cada evento enviado à Meta (sucesso ou falha, com o motivo).
metaAdsRoutes.get("/meta-ads/conversion-logs", isAuth, MetaAdsController.conversionLogs);

// Histórico do que foi devolvido à Meta (e do que ficou pendente).
metaAdsRoutes.get(
  "/meta-ads/conversion-events",
  isAuth,
  MetaAdsController.conversionEvents
);

metaAdsRoutes.delete(
  "/meta-ads/conversion-config",
  isAuth,
  MetaAdsController.removeConversionConfig
);

export default metaAdsRoutes;
