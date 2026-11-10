import { Router, Request, Response } from "express";
import isAuth from "../middleware/isAuth";
import User from "../models/User";
import AppError from "../errors/AppError";
import SimularLembreteKanbanService from "../services/CompanyServices/SimularLembreteKanbanService";
import Setting from "../models/Setting";
import {
  CardsParadosDoKanbanService,
  MAX_CARDS_DESTACADOS
} from "../services/CompanyServices/ColunasParadasDoKanbanService";
import {
  lerLimiarDeDias,
  lerColunasIgnoradas
} from "../helpers/lembreteDoKanban";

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

/**
 * Os cards parados da empresa do token, para o Kanban destacar quando a pessoa
 * chega pelo botão "Ir para o Kanban" do lembrete. Mesma régua do popup
 * (limiar e colunas ignoradas da empresa). Qualquer usuário logado: é só uma
 * lista de ids da própria empresa, e o quadro já mostra esses cards.
 */
kanbanReminderRoutes.get(
  "/kanban-reminder/stale",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    const companyId = Number(req.user.companyId);
    const linhas = await Setting.findAll({
      where: {
        companyId,
        key: ["lembreteKanbanDiasParado", "lembreteKanbanColunasIgnoradas"]
      },
      attributes: ["key", "value"]
    });
    const valor = (k: string) => linhas.find(l => l.key === k)?.value;
    const limiarDias = lerLimiarDeDias(valor("lembreteKanbanDiasParado"));
    const agora = Date.now();

    const cards = await CardsParadosDoKanbanService(
      companyId,
      limiarDias,
      agora,
      lerColunasIgnoradas(valor("lembreteKanbanColunasIgnoradas"))
    );

    return res.json({
      limiarDias,
      truncado: cards.length >= MAX_CARDS_DESTACADOS,
      cards: cards.map(c => ({
        ticketId: Number(c.ticketId),
        tagId: Number(c.tagId),
        coluna: c.coluna,
        dias: Math.max(
          0,
          Math.floor((agora - new Date(c.entrouEm).getTime()) / 86400000)
        )
      }))
    });
  }
);

export default kanbanReminderRoutes;
