import express from "express";
import isAuth from "../middleware/isAuth";

import * as FinancialController from "../controllers/FinancialController";

const financialRoutes = express.Router();

// Nome fixo antes de "/finance/:id", senão "summary" vira um id.
financialRoutes.get("/finance/summary", isAuth, FinancialController.overview);

financialRoutes.get("/finance/dre", isAuth, FinancialController.dre);

financialRoutes.get("/finance", isAuth, FinancialController.index);
financialRoutes.post("/finance", isAuth, FinancialController.store);
financialRoutes.put("/finance/:id", isAuth, FinancialController.update);
financialRoutes.put("/finance/:id/settle", isAuth, FinancialController.settle);
financialRoutes.delete("/finance/:id", isAuth, FinancialController.remove);

export default financialRoutes;
