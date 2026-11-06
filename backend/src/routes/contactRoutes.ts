import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";

import * as ContactController from "../controllers/ContactController";
import * as ImportPhoneContactsController from "../controllers/ImportPhoneContactsController";

const contactRoutes = express.Router();

// API externa (token da CONEXÃO): o agente de IA espelha o nome do cliente.
// Declarada ANTES das rotas /contacts/:contactId — mesmo cuidado das outras
// rotas de nome fixo (o Express casa na ordem).
contactRoutes.post(
  "/api/contacts/nome",
  tokenAuth,
  ContactController.setNomeViaApi
);

// Idem para o e-mail que o cliente deu ao agendar (vai em hash para a Meta).
contactRoutes.post(
  "/api/contacts/email",
  tokenAuth,
  ContactController.setEmailViaApi
);

contactRoutes.post(
  "/contacts/import",
  isAuth,
  ImportPhoneContactsController.store
);

contactRoutes.get("/contacts", isAuth, ContactController.index);

contactRoutes.get("/contacts/list", isAuth, ContactController.list);

// Nome fixo ANTES de /contacts/:contactId, senão "birthdays-today" vira um id.
contactRoutes.get("/contacts/birthdays-today", isAuth, ContactController.birthdaysToday);

contactRoutes.get("/contacts/:contactId", isAuth, ContactController.show);

contactRoutes.post("/contacts", isAuth, ContactController.store);

contactRoutes.post("/contacts/upload", isAuth, ContactController.storeUpload);

contactRoutes.put("/contacts/:contactId", isAuth, ContactController.update);

contactRoutes.delete("/contacts/:contactId", isAuth, ContactController.remove);

contactRoutes.put("/contacts/toggleDisableBot/:contactId", isAuth, ContactController.toggleDisableBot);

export default contactRoutes;
