import express from "express";
import isAuth from "../middleware/isAuth";

import * as UsedDeviceController from "../controllers/UsedDeviceController";

const usedDeviceRoutes = express.Router();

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
