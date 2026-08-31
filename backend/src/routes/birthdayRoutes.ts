import express from "express";
import isAuth from "../middleware/isAuth";

import * as BirthdayController from "../controllers/BirthdayController";

const birthdayRoutes = express.Router();

birthdayRoutes.get("/birthday-settings", isAuth, BirthdayController.index);

birthdayRoutes.put("/birthday-settings", isAuth, BirthdayController.update);

birthdayRoutes.post(
  "/birthday-settings/simulate",
  isAuth,
  BirthdayController.simulate
);

export default birthdayRoutes;
