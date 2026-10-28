import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";

import * as ScheduleController from "../controllers/ScheduleController";
import * as ScheduleApiController from "../controllers/ScheduleApiController";
import multer from "multer";
import uploadConfig from "../config/upload";

const upload = multer(uploadConfig);

const scheduleRoutes = express.Router();

scheduleRoutes.get("/schedules", isAuth, ScheduleController.index);

scheduleRoutes.post("/schedules", isAuth, ScheduleController.store);

scheduleRoutes.put("/schedules/:scheduleId", isAuth, ScheduleController.update);

scheduleRoutes.get("/schedules/:scheduleId", isAuth, ScheduleController.show);

scheduleRoutes.delete("/schedules/:scheduleId", isAuth, ScheduleController.remove);

scheduleRoutes.post("/schedules/:id/media-upload", isAuth, upload.array("file"), ScheduleController.mediaUpload);

scheduleRoutes.delete("/schedules/:id/media-upload", isAuth, ScheduleController.deleteMedia);

// API externa: o agente de IA agenda e cancela a mensagem do cliente da conversa (2026-10-28).
scheduleRoutes.post("/api/schedules", tokenAuth, ScheduleApiController.agendarViaApi);
scheduleRoutes.delete("/api/schedules", tokenAuth, ScheduleApiController.cancelarViaApi);

export default scheduleRoutes;
