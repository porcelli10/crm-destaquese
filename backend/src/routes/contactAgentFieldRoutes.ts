import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import * as ContactAgentFieldController from "../controllers/ContactAgentFieldController";

const contactAgentFieldRoutes = express.Router();

// API externa (token da CONEXÃO): o agente de IA grava o que aprendeu na ficha.
contactAgentFieldRoutes.post(
  "/api/leads/ficha",
  tokenAuth,
  ContactAgentFieldController.setViaApi
);

// A lista de campos da empresa. Rota de nome FIXO, e por isso declarada antes
// de qualquer `/agent-fields/:algo` que venha a existir — a mesma armadilha de
// "notifications", "logo" e "board" nas O.S.
contactAgentFieldRoutes.get(
  "/agent-fields/list",
  isAuth,
  ContactAgentFieldController.listaIndex
);

contactAgentFieldRoutes.put(
  "/agent-fields/list",
  isAuth,
  ContactAgentFieldController.listaUpdate
);

// A ficha de um contato (gaveta do atendimento).
contactAgentFieldRoutes.get(
  "/contacts/:contactId/agent-fields",
  isAuth,
  ContactAgentFieldController.show
);

contactAgentFieldRoutes.put(
  "/contacts/:contactId/agent-fields",
  isAuth,
  ContactAgentFieldController.save
);

export default contactAgentFieldRoutes;
