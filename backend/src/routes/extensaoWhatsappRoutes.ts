import { Router } from "express";

import isAuth from "../middleware/isAuth";
import * as ExtensaoWhatsappController from "../controllers/ExtensaoWhatsappController";

// A extensão do Chrome que abre o CRM ao lado do WhatsApp Web (2026-11-05).
// Login do próprio usuário (isAuth): o que ela grava sai no nome de quem fez.
const extensaoWhatsappRoutes = Router();

extensaoWhatsappRoutes.get(
  "/extensao/conversa",
  isAuth,
  ExtensaoWhatsappController.conversa
);

export default extensaoWhatsappRoutes;
