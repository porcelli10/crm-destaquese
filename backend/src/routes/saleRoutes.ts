import express from "express";
import isAuth from "../middleware/isAuth";
import * as SaleController from "../controllers/SaleController";

const saleRoutes = express.Router();

saleRoutes.get("/sales", isAuth, SaleController.index);
saleRoutes.post("/sales", isAuth, SaleController.store);
saleRoutes.get("/sales/:id", isAuth, SaleController.show);
saleRoutes.put("/sales/:id", isAuth, SaleController.update);
saleRoutes.post("/sales/:id/close", isAuth, SaleController.close);
saleRoutes.post("/sales/:id/cancel", isAuth, SaleController.cancel);
saleRoutes.delete("/sales/:id", isAuth, SaleController.remove);

export default saleRoutes;
