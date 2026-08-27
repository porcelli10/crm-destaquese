import express from "express";
import isAuth from "../middleware/isAuth";

import * as RouletteController from "../controllers/RouletteController";

const rouletteRoutes = express.Router();

/*
 * As rotas de NOME FIXO vêm antes de `/roulettes/:rouletteId`, senão "spins" e
 * "coupons" viram um id. É a mesma armadilha já documentada em "notifications",
 * "logo", "board" e "painel".
 */
rouletteRoutes.get("/roulettes/spins", isAuth, RouletteController.spins);

rouletteRoutes.get(
  "/roulettes/coupons/:code",
  isAuth,
  RouletteController.showCoupon
);
rouletteRoutes.post(
  "/roulettes/coupons/:code/redeem",
  isAuth,
  RouletteController.redeemCoupon
);

rouletteRoutes.get("/roulettes", isAuth, RouletteController.index);
rouletteRoutes.post("/roulettes", isAuth, RouletteController.store);
rouletteRoutes.get(
  "/roulettes/:rouletteId",
  isAuth,
  RouletteController.show
);
rouletteRoutes.put(
  "/roulettes/:rouletteId",
  isAuth,
  RouletteController.update
);
rouletteRoutes.delete(
  "/roulettes/:rouletteId",
  isAuth,
  RouletteController.remove
);

export default rouletteRoutes;
