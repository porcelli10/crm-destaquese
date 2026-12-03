import express from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import { MAX_BYTES_DA_FOTO, MAX_FOTOS_POR_ETAPA } from "../helpers/fotoDoAparelho";

import * as UsedDeviceController from "../controllers/UsedDeviceController";
import * as DevicePriceController from "../controllers/DevicePriceController";

// Em MEMÓRIA: a foto só vai para `public/` depois de conferida (ver
// FotosDoAparelhoService). O `uploadConfig` gravaria antes, com o nome original.
const uploadDeFotos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES_DA_FOTO, files: MAX_FOTOS_POR_ETAPA }
});

// A planilha da tabela de preços: em memória, só é lida (nada vai a disco).
const uploadDaTabela = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
});

const usedDeviceRoutes = express.Router();

// Tabela de preços e de troca (2026-12-03) — antes de "/used-devices/:id".
usedDeviceRoutes.get("/used-devices/price-table", isAuth, DevicePriceController.show);
usedDeviceRoutes.put("/used-devices/price-table-settings", isAuth, DevicePriceController.saveSettings);
usedDeviceRoutes.post(
  "/used-devices/price-table/import",
  isAuth,
  uploadDaTabela.single("file"),
  DevicePriceController.importSpreadsheet
);
usedDeviceRoutes.put("/used-devices/price-table/:kind", isAuth, DevicePriceController.saveKind);
usedDeviceRoutes.post("/used-devices/price-table/:id/stock", isAuth, DevicePriceController.addToStock);
usedDeviceRoutes.get("/used-devices/price-suggestion", isAuth, DevicePriceController.suggestion);

// Para o agente de IA: o que está disponível, com preço, parcelas e troca.
usedDeviceRoutes.get("/api/aparelhos", tokenAuth, DevicePriceController.forAgent);

// Rotas de nome fixo ANTES de "/used-devices/:id", senão "settings" vira id.
usedDeviceRoutes.get("/used-devices/settings", isAuth, UsedDeviceController.getSettings);
usedDeviceRoutes.put("/used-devices/settings", isAuth, UsedDeviceController.putSettings);

usedDeviceRoutes.get("/used-devices", isAuth, UsedDeviceController.index);
usedDeviceRoutes.post("/used-devices", isAuth, UsedDeviceController.store);
usedDeviceRoutes.get("/used-devices/:id", isAuth, UsedDeviceController.show);
usedDeviceRoutes.put("/used-devices/:id", isAuth, UsedDeviceController.update);
usedDeviceRoutes.post("/used-devices/:id/costs", isAuth, UsedDeviceController.addCost);
usedDeviceRoutes.delete(
  "/used-devices/:id/costs/:costId",
  isAuth,
  UsedDeviceController.removeCost
);
usedDeviceRoutes.post(
  "/used-devices/:id/photos",
  isAuth,
  uploadDeFotos.array("photos", MAX_FOTOS_POR_ETAPA),
  UsedDeviceController.addPhotos
);
usedDeviceRoutes.delete(
  "/used-devices/:id/photos/:photoId",
  isAuth,
  UsedDeviceController.removePhoto
);
usedDeviceRoutes.post("/used-devices/:id/sell", isAuth, UsedDeviceController.sell);
usedDeviceRoutes.post("/used-devices/:id/undo-sale", isAuth, UsedDeviceController.undoSale);
usedDeviceRoutes.post("/used-devices/:id/cancel", isAuth, UsedDeviceController.cancel);
usedDeviceRoutes.get(
  "/used-devices/:id/purchase-term",
  isAuth,
  UsedDeviceController.purchaseTerm
);
usedDeviceRoutes.get("/used-devices/:id/sale-term", isAuth, UsedDeviceController.saleTerm);

export default usedDeviceRoutes;
