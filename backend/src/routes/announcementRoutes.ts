import express from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";
import * as AnnouncementController from "../controllers/AnnouncementController";

const upload = multer(uploadConfig);
const routes = express.Router();

// Nomes fixos ANTES de /announcements/:id.
routes.get("/announcements/pending", isAuth, AnnouncementController.pending);
routes.get("/announcements/history", isAuth, AnnouncementController.history);

routes.get("/announcements", isAuth, AnnouncementController.index);
routes.post("/announcements", isAuth, AnnouncementController.store);
routes.put("/announcements/:id", isAuth, AnnouncementController.update);
routes.delete("/announcements/:id", isAuth, AnnouncementController.remove);
routes.post("/announcements/:id/seen", isAuth, AnnouncementController.seen);
routes.post("/announcements/:id/approve", isAuth, AnnouncementController.approve);
routes.post("/announcements/:id/reject", isAuth, AnnouncementController.reject);
routes.post("/announcements/:id/archive", isAuth, AnnouncementController.archive);
routes.post(
  "/announcements/:id/media-upload",
  isAuth,
  upload.array("file"),
  AnnouncementController.mediaUpload
);
routes.delete("/announcements/:id/media-upload", isAuth, AnnouncementController.deleteMedia);

export default routes;
