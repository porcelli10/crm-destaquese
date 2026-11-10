import { Router, Request, Response } from "express";
import isAuth from "../middleware/isAuth";
import User from "../models/User";
import AppError from "../errors/AppError";
import SimularLembreteKanbanService from "../services/CompanyServices/SimularLembreteKanbanService";

const kanbanReminderRoutes = Router();

/**
 * Manda o lembrete do Kanban, com os números de agora, só para o usuário do
 * e-mail informado. Só super-admin: ela alcança usuário de qualquer empresa.
 */
kanbanReminderRoutes.post(
  "/kanban-reminder/simulate",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    const quem = await User.findByPk(req.user.id, { attributes: ["super"] });
    if (!quem?.super) throw new AppError("ERR_NO_PERMISSION", 403);

    const resultado = await SimularLembreteKanbanService(req.body?.email);
    return res.json(resultado);
  }
);

export default kanbanReminderRoutes;
