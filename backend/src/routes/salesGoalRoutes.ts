import express from "express";
import isAuth from "../middleware/isAuth";

import * as SalesGoalController from "../controllers/SalesGoalController";

const salesGoalRoutes = express.Router();

salesGoalRoutes.get("/sales-goals", isAuth, SalesGoalController.index);

// PUT: a tela manda as metas do mês; só as linhas enviadas são tocadas.
salesGoalRoutes.put("/sales-goals", isAuth, SalesGoalController.update);

export default salesGoalRoutes;
