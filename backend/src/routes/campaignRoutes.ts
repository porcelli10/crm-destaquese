import express from "express";
import isAuth from "../middleware/isAuth";

import * as CampaignController from "../controllers/CampaignController";
import multer from "multer";
import uploadConfig from "../config/upload";

const upload = multer(uploadConfig);

const routes = express.Router();

routes.get("/campaigns/list", isAuth, CampaignController.findList);

routes.get("/campaigns", isAuth, CampaignController.index);

// ANTES de /campaigns/:id, senao "channels" vira um id -- a mesma armadilha
// de "notifications", "logo", "board" e "painel".
routes.get("/campaigns/channels", isAuth, CampaignController.channels);

// Idem: ANTES de /campaigns/:id.
routes.post(
  "/campaigns/audience/preview",
  isAuth,
  CampaignController.audiencePreview
);

routes.post(
  "/campaigns/audience/contacts",
  isAuth,
  CampaignController.audienceContacts
);

// Custo estimado na Meta, para o popup antes de agendar. ANTES de /campaigns/:id.
routes.post(
  "/campaigns/cost-estimate",
  isAuth,
  CampaignController.costEstimate
);

// Tarifas da plataforma (Empresa 1). ANTES de /campaigns/:id.
routes.get("/campaigns/cost-rates", isAuth, CampaignController.costRates);

routes.get("/campaigns/:id", isAuth, CampaignController.show);

// Contagens do relatório, sem a lista nem os envios (ver o service).
routes.get("/campaigns/:id/report", isAuth, CampaignController.report);

routes.post("/campaigns", isAuth, CampaignController.store);

routes.put("/campaigns/:id", isAuth, CampaignController.update);

routes.delete("/campaigns/:id", isAuth, CampaignController.remove);

routes.post("/campaigns/:id/cancel", isAuth, CampaignController.cancel);

routes.post("/campaigns/:id/restart", isAuth, CampaignController.restart);

routes.post(
  "/campaigns/:id/media-upload",
  isAuth,
  upload.array("file"),
  CampaignController.mediaUpload
);

routes.delete(
  "/campaigns/:id/media-upload",
  isAuth,
  CampaignController.deleteMedia
);

export default routes;
