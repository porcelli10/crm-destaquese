import express from "express";
import isAuth from "../middleware/isAuth";

import * as ServiceOrderController from "../controllers/ServiceOrderController";

const serviceOrderRoutes = express.Router();

serviceOrderRoutes.get(
  "/service-orders/statuses",
  isAuth,
  ServiceOrderController.statuses
);

serviceOrderRoutes.get("/service-orders", isAuth, ServiceOrderController.index);

serviceOrderRoutes.post("/service-orders", isAuth, ServiceOrderController.store);

serviceOrderRoutes.get(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.show
);

serviceOrderRoutes.put(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.update
);

serviceOrderRoutes.delete(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.remove
);

serviceOrderRoutes.get(
  "/service-orders/:id/pdf",
  isAuth,
  ServiceOrderController.pdf
);

serviceOrderRoutes.post(
  "/service-orders/:id/send",
  isAuth,
  ServiceOrderController.send
);

export default serviceOrderRoutes;
