import express from "express";
import isAuth from "../middleware/isAuth";

import * as PurchaseController from "../controllers/PurchaseController";

const purchaseRoutes = express.Router();

// Fornecedores primeiro: "/purchases/suppliers" não pode cair no "/:id".
purchaseRoutes.get("/purchases/suppliers", isAuth, PurchaseController.suppliers);
purchaseRoutes.post("/purchases/suppliers", isAuth, PurchaseController.storeSupplier);
purchaseRoutes.put(
  "/purchases/suppliers/:id",
  isAuth,
  PurchaseController.updateSupplierController
);

purchaseRoutes.get("/purchases", isAuth, PurchaseController.index);
purchaseRoutes.post("/purchases", isAuth, PurchaseController.store);
purchaseRoutes.get("/purchases/:id", isAuth, PurchaseController.show);
purchaseRoutes.put("/purchases/:id", isAuth, PurchaseController.update);
purchaseRoutes.post("/purchases/:id/receive", isAuth, PurchaseController.receive);
purchaseRoutes.delete("/purchases/:id", isAuth, PurchaseController.remove);

export default purchaseRoutes;
