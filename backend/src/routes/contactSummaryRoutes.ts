import express from "express";
import isAuth from "../middleware/isAuth";

import * as ContactSummaryController from "../controllers/ContactSummaryController";

const contactSummaryRoutes = express.Router();

contactSummaryRoutes.get("/contacts/:contactId/summaries", isAuth, ContactSummaryController.index);
contactSummaryRoutes.post("/contacts/:contactId/summaries", isAuth, ContactSummaryController.store);
contactSummaryRoutes.post("/contact-summaries/:id/regravar", isAuth, ContactSummaryController.regravar);
contactSummaryRoutes.put("/contact-summaries/:id", isAuth, ContactSummaryController.update);
contactSummaryRoutes.delete("/contact-summaries/:id", isAuth, ContactSummaryController.remove);

export default contactSummaryRoutes;
