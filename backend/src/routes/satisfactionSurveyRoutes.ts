import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as SatisfactionSurveyController from "../controllers/SatisfactionSurveyController";

const satisfactionSurveyRoutes = Router();

satisfactionSurveyRoutes.post(
  "/satisfaction-surveys/template",
  isAuth,
  SatisfactionSurveyController.criarTemplate
);

export default satisfactionSurveyRoutes;
