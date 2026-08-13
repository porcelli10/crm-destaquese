import express from "express";
import isAuth from "../middleware/isAuth";

import * as KanbanTemplateController from "../controllers/KanbanTemplateController";

const kanbanTemplateRoutes = express.Router();

// Catalogo dos modelos de pipeline. Qualquer usuario logado pode LISTAR (a
// tela precisa mostrar a previa das colunas); aplicar exige admin, e a
// verificacao esta no controller.
kanbanTemplateRoutes.get(
  "/kanban/templates",
  isAuth,
  KanbanTemplateController.index
);

kanbanTemplateRoutes.post(
  "/kanban/templates/:templateId/apply",
  isAuth,
  KanbanTemplateController.apply
);

export default kanbanTemplateRoutes;
