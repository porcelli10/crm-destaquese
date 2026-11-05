import express from "express";
import multer from "multer";

import isAuth from "../middleware/isAuth";
import * as FiscalSettingController from "../controllers/FiscalSettingController";
import { TAMANHO_MAXIMO_PFX } from "../services/FiscalServices/ConfiguracaoFiscalService";

/*
 * O certificado fica em MEMÓRIA, nunca no `uploadConfig`: aquele grava em
 * `public/`, que é servido por URL sem login. Um .pfx ali seria o certificado
 * digital da empresa à disposição de quem adivinhasse o nome.
 */
const uploadCertificado = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANHO_MAXIMO_PFX, files: 1 }
});

const fiscalSettingRoutes = express.Router();

fiscalSettingRoutes.get("/fiscal-settings", isAuth, FiscalSettingController.index);
fiscalSettingRoutes.put("/fiscal-settings", isAuth, FiscalSettingController.update);
fiscalSettingRoutes.post(
  "/fiscal-settings/certificate",
  isAuth,
  uploadCertificado.single("certificado"),
  FiscalSettingController.uploadCertificate
);
fiscalSettingRoutes.delete(
  "/fiscal-settings/certificate",
  isAuth,
  FiscalSettingController.removeCertificate
);

fiscalSettingRoutes.get(
  "/fiscal-settings/template",
  isAuth,
  FiscalSettingController.templateStatus
);
fiscalSettingRoutes.post(
  "/fiscal-settings/template",
  isAuth,
  FiscalSettingController.templateCreate
);

export default fiscalSettingRoutes;
