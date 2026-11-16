import express from "express";
import isAuth from "../middleware/isAuth";

import * as DeliveryController from "../controllers/DeliveryController";
import * as PublicDeliveryController from "../controllers/PublicDeliveryController";

const deliveryRoutes = express.Router();

// ---------- Painel (com login) ----------
// Nomes fixos ANTES de "/deliveries/:id".
deliveryRoutes.get("/deliveries/couriers", isAuth, DeliveryController.couriers);
deliveryRoutes.post("/deliveries/couriers", isAuth, DeliveryController.storeCourier);
deliveryRoutes.put("/deliveries/couriers/:id", isAuth, DeliveryController.updateCourier);
deliveryRoutes.post(
  "/deliveries/couriers/:id/token",
  isAuth,
  DeliveryController.regenerateCourierToken
);
deliveryRoutes.get("/deliveries/setup", isAuth, DeliveryController.setup);
deliveryRoutes.get("/deliveries/customer-location", isAuth, DeliveryController.customerLocation);

deliveryRoutes.get("/deliveries", isAuth, DeliveryController.index);
deliveryRoutes.post("/deliveries", isAuth, DeliveryController.store);
deliveryRoutes.get("/deliveries/:id", isAuth, DeliveryController.show);
deliveryRoutes.put("/deliveries/:id", isAuth, DeliveryController.update);
deliveryRoutes.post("/deliveries/:id/start", isAuth, DeliveryController.start);
deliveryRoutes.post("/deliveries/:id/arriving", isAuth, DeliveryController.arriving);
deliveryRoutes.post("/deliveries/:id/finish", isAuth, DeliveryController.finish);
deliveryRoutes.post("/deliveries/:id/cancel", isAuth, DeliveryController.cancel);

// ---------- Públicas (sem login) ----------
/*
 * O app do motoboy manda POST de formulário; versões antigas mandavam GET com
 * query. Quem identifica o motoboy é o token (128 bits) no campo "Device
 * identifier" do app — ou no fim da URL.
 */
const formulario = express.urlencoded({ extended: false, limit: "20kb" });
deliveryRoutes.post("/public/rastreio", formulario, PublicDeliveryController.receive);
deliveryRoutes.get("/public/rastreio", PublicDeliveryController.receive);
deliveryRoutes.post("/public/rastreio/:token", formulario, PublicDeliveryController.receive);
deliveryRoutes.get("/public/rastreio/:token", PublicDeliveryController.receive);

// O cliente acompanha a entrega por aqui.
deliveryRoutes.get("/public/deliveries/:token", PublicDeliveryController.show);

export default deliveryRoutes;
