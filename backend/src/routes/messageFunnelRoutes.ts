import express from "express";
import multer from "multer";

import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";
import * as MediaAssetController from "../controllers/MediaAssetController";
import * as MessageFunnelController from "../controllers/MessageFunnelController";

const messageFunnelRoutes = express.Router();
const upload = multer(uploadConfig);

/*
 * A permissão de admin é conferida no CONTROLLER, junto do dado — e não aqui.
 * É a mesma escolha do SMS e da cobrança: a régua perto da consulta é a que não
 * se esquece quando alguém acrescenta uma rota.
 */

// --- Biblioteca de mídia ---
//
// Prefixo próprio, então "media" nunca vira um :id — a armadilha já
// documentada em "logo", "notifications", "board" e "painel".
messageFunnelRoutes.get("/funnels/media", isAuth, MediaAssetController.index);
messageFunnelRoutes.post(
  "/funnels/media",
  isAuth,
  upload.single("file"),
  MediaAssetController.store
);
messageFunnelRoutes.delete(
  "/funnels/media/:mediaId",
  isAuth,
  MediaAssetController.remove
);

// --- Execuções ---
//
// Declarada ANTES de "/funnels/:funnelId": sem isso "runs" vira um id.
messageFunnelRoutes.get("/funnels/runs", isAuth, MessageFunnelController.runs);

// --- Os funis ---
messageFunnelRoutes.get("/funnels", isAuth, MessageFunnelController.index);
messageFunnelRoutes.post("/funnels", isAuth, MessageFunnelController.store);
messageFunnelRoutes.put(
  "/funnels/:funnelId",
  isAuth,
  MessageFunnelController.update
);
messageFunnelRoutes.delete(
  "/funnels/:funnelId",
  isAuth,
  MessageFunnelController.remove
);

export default messageFunnelRoutes;
