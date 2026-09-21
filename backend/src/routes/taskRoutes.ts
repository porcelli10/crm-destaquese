import express from "express";
import isAuth from "../middleware/isAuth";

import * as TaskController from "../controllers/TaskController";

const taskRoutes = express.Router();

// `/tasks/resumo` vem ANTES de `/tasks/:id`, senão "resumo" vira um id —
// a mesma armadilha de "notifications", "logo", "board" e "painel".
taskRoutes.get("/tasks/resumo", isAuth, TaskController.resumo);
taskRoutes.get("/tasks", isAuth, TaskController.index);
taskRoutes.get("/tasks/:id", isAuth, TaskController.show);
taskRoutes.post("/tasks", isAuth, TaskController.store);
taskRoutes.put("/tasks/:id", isAuth, TaskController.update);
taskRoutes.delete("/tasks/:id", isAuth, TaskController.remove);

export default taskRoutes;
