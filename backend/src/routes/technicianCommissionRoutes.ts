import express from "express";
import isAuth from "../middleware/isAuth";

import * as TechnicianCommissionController from "../controllers/TechnicianCommissionController";

const technicianCommissionRoutes = express.Router();

technicianCommissionRoutes.get(
  "/technician-commissions/settings",
  isAuth,
  TechnicianCommissionController.settings
);
technicianCommissionRoutes.put(
  "/technician-commissions/settings",
  isAuth,
  TechnicianCommissionController.saveSettings
);
technicianCommissionRoutes.get(
  "/technician-commissions/pdf",
  isAuth,
  TechnicianCommissionController.pdf
);
technicianCommissionRoutes.post(
  "/technician-commissions/close",
  isAuth,
  TechnicianCommissionController.close
);
technicianCommissionRoutes.delete(
  "/technician-commissions/closings/:closingId",
  isAuth,
  TechnicianCommissionController.undoClosing
);
technicianCommissionRoutes.get(
  "/technician-commissions",
  isAuth,
  TechnicianCommissionController.index
);

export default technicianCommissionRoutes;
