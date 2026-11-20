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
  lerColunasIgnoradas,
  DIAS_DO_ADIAMENTO,
  EVENTOS_DA_TELA
} from "../helpers/lembreteDoKanban";
import Ticket from "../models/Ticket";
import KanbanReminderEvent from "../models/KanbanReminderEvent";
import AvisoPendenteDoLembreteService from "../services/CompanyServices/AvisoPendenteDoLembreteService";

const kanbanReminderRoutes = Router();

/** O ticket é da empresa do token? Devolve o dono; 404 se não for. */
const ticketDaEmpresa = async (ticketId: unknown, companyId: number) => {
  const id = Number(ticketId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("ERR_NO_TICKET_FOUND", 404);
  const ticket = await Ticket.findOne({
    where: { id, companyId },
    attributes: ["id", "userId"]
  });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);
  return ticket;
};

/**
 * O aviso de hoje para quem abriu o painel depois do horário. `{ aviso: null }`
 * na maior parte do dia — ver `AvisoPendenteDoLembreteService`.
 */
kanbanReminderRoutes.get(
  "/kanban-reminder/pending",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    const aviso = await AvisoPendenteDoLembreteService({
      userId: Number(req.user.id),
      companyId: Number(req.user.companyId)
    });
    return res.json({ aviso });
  }
);

/**
 * A tela registra o que a pessoa fez com o aviso (`EVENTOS_DA_TELA`). É o que
 * permite medir o lembrete sem adivinhar pelo horário dos movimentos, e o que
 * diz ao `pending` que a pessoa já viu o de hoje.
 */
kanbanReminderRoutes.post(
  "/kanban-reminder/events",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    const companyId = Number(req.user.companyId);
    const type = String(req.body?.type || "");
    if (!(EVENTOS_DA_TELA as readonly string[]).includes(type)) {
      throw new AppError("Evento desconhecido.", 400);
    }
    const ticketId = req.body?.ticketId
      ? (await ticketDaEmpresa(req.body.ticketId, companyId)).id
      : null;

    // Só o que a tela tem motivo para mandar; nada de texto livre.
    const numero = (v: unknown) =>
      Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : undefined;
    const papel = ["scheduled", "closed", "lost"].includes(String(req.body?.papel))
      ? String(req.body.papel)
      : undefined;

    await KanbanReminderEvent.create({
      companyId,
      userId: Number(req.user.id),
      ticketId,
      type,
      payload: {
        modo: req.body?.modo === "cards" ? "cards" : "resumo",
        tagId: numero(req.body?.tagId),
        papel,
        cards: numero(req.body?.cards)
      }
    } as any);
    return res.status(201).json({ ok: true });
  }
);

/**
 * "Ainda negociando": o card sai do aviso por `DIAS_DO_ADIAMENTO` dias. O
 * quadro não muda. Só o dono do atendimento ou um admin; card sem dono,
 * qualquer um da empresa que o recebeu no aviso.
 */
const tirarDoAviso = async (
  req: Request,
  type: "snoozed" | "ignored",
  until: Date | null
) => {
  const companyId = Number(req.user.companyId);
  const userId = Number(req.user.id);
  const ticket = await ticketDaEmpresa(req.body?.ticketId, companyId);
  if (
    ticket.userId &&
    Number(ticket.userId) !== userId &&
    req.user.profile !== "admin"
  ) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  await KanbanReminderEvent.create({
    companyId,
    userId,
    ticketId: ticket.id,
    type,
    until,
    payload: { modo: "cards" }
  } as any);
};

kanbanReminderRoutes.post(
  "/kanban-reminder/snooze",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    const until = new Date(Date.now() + DIAS_DO_ADIAMENTO * 24 * 60 * 60 * 1000);
    await tirarDoAviso(req, "snoozed", until);
    return res.status(201).json({ until });
  }
);

/**
 * "Não fazer nada": o card não volta ao aviso enquanto estiver na coluna em
 * que está (a consulta compara o `createdAt` do evento com o do `TicketTags`).
 * O quadro não muda. Mesma permissão do "ainda negociando".
 */
kanbanReminderRoutes.post(
  "/kanban-reminder/ignore",
  isAuth,
  async (req: Request, res: Response): Promise<Response> => {
    await tirarDoAviso(req, "ignored", null);
    return res.status(201).json({ ok: true });
  }
);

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

    // `cards: true` mostra o aviso em cards mesmo com o modo desligado na
    // empresa — é para ver antes de ligar.
    const resultado = await SimularLembreteKanbanService(
      req.body?.email,
      Date.now(),
      req.body?.cards === true
    );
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
