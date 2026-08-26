import express from "express";
import isAuth from "../middleware/isAuth";

import * as PipelineController from "../controllers/PipelineController";

const pipelineRoutes = express.Router();

pipelineRoutes.get("/pipelines", isAuth, PipelineController.index);
pipelineRoutes.post("/pipelines", isAuth, PipelineController.store);
pipelineRoutes.put("/pipelines/:pipelineId", isAuth, PipelineController.update);
pipelineRoutes.delete(
  "/pipelines/:pipelineId",
  isAuth,
  PipelineController.remove
);

export default pipelineRoutes;
