import express from "express";
import isAuth from "../middleware/isAuth";

import * as ReportController from "../controllers/ReportController";

const reportRoutes = express.Router();

reportRoutes.get("/reports/tickets", isAuth, ReportController.tickets);

reportRoutes.get("/reports/margin", isAuth, ReportController.margin);

export default reportRoutes;
