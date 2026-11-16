import { Router } from "express";
import isAuth from "../middleware/isAuth";
import * as KanbanAutomationController from "../controllers/KanbanAutomationController";

const kanbanAutomationRoutes = Router();

kanbanAutomationRoutes.get(
  "/kanban-automations",
  isAuth,
  KanbanAutomationController.index
);

// ANTES de qualquer "/kanban-automations/:id", senao "runs" vira um id — a
// armadilha ja documentada em "notifications", "logo", "board" e "painel".
kanbanAutomationRoutes.get(
  "/kanban-automations/runs",
  isAuth,
  KanbanAutomationController.runs
);

// Idem: antes de "/kanban-automations/:id".
kanbanAutomationRoutes.get(
  "/kanban-automations/campos-do-card",
  isAuth,
  KanbanAutomationController.camposDoCard
);

// Idem: antes de "/kanban-automations/:id".
kanbanAutomationRoutes.get(
  "/kanban-automations/retroactive-count",
  isAuth,
  KanbanAutomationController.retroactiveCount
);

// Idem: antes de "/kanban-automations/:id".
kanbanAutomationRoutes.get(
  "/kanban-automations/conversoes-automaticas",
  isAuth,
  KanbanAutomationController.conversoesAutomaticas
);

// Idem: antes de "/kanban-automations/:id".
kanbanAutomationRoutes.get(
  "/kanban-automations/prazo-count",
  isAuth,
  KanbanAutomationController.prazoCount
);

kanbanAutomationRoutes.post(
  "/kanban-automations/:id/run-retroactive",
  isAuth,
  KanbanAutomationController.runRetroactive
);

kanbanAutomationRoutes.post(
  "/kanban-automations/trigger",
  isAuth,
  KanbanAutomationController.trigger
);

kanbanAutomationRoutes.post(
  "/kanban-automations",
  isAuth,
  KanbanAutomationController.store
);

kanbanAutomationRoutes.put(
  "/kanban-automations/:id",
  isAuth,
  KanbanAutomationController.update
);

kanbanAutomationRoutes.delete(
  "/kanban-automations/:id",
  isAuth,
  KanbanAutomationController.remove
);

export default kanbanAutomationRoutes;
