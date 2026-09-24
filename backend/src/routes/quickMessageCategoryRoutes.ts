import express from "express";
import isAuth from "../middleware/isAuth";

import * as QuickMessageCategoryController from "../controllers/QuickMessageCategoryController";

const routes = express.Router();

// Prefixo próprio: "/quick-messages/categories" viraria um id em
// "/quick-messages/:id".
routes.get("/quick-message-categories", isAuth, QuickMessageCategoryController.index);
routes.post("/quick-message-categories", isAuth, QuickMessageCategoryController.store);
routes.put("/quick-message-categories/:id", isAuth, QuickMessageCategoryController.update);
routes.delete("/quick-message-categories/:id", isAuth, QuickMessageCategoryController.remove);

export default routes;
