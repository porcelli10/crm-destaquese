import { Request, Response } from "express";

import ListarTarefasService from "../services/TaskServices/ListarTarefasService";
import CriarTarefaService from "../services/TaskServices/CriarTarefaService";
import AtualizarTarefaService from "../services/TaskServices/AtualizarTarefaService";
import ApagarTarefaService from "../services/TaskServices/ApagarTarefaService";
import ResumoDeTarefasService from "../services/TaskServices/ResumoDeTarefasService";
import { tarefaDaEmpresa } from "../services/TaskServices/comum";
import { LEMBRETES_SUGERIDOS_MIN } from "../helpers/tarefa";

/**
 * As tarefas da equipe. A empresa vem SEMPRE do token — nenhuma rota aceita
 * `companyId` na query ou no corpo.
 */

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actorId } = req.user;
  const {
    escopo,
    situacao,
    ticketId,
    contactId,
    searchParam,
    pageNumber,
    pageSize
  } = req.query as Record<string, string>;

  const resultado = await ListarTarefasService({
    companyId,
    actorId: Number(actorId),
    escopo,
    situacao,
    ticketId,
    contactId,
    searchParam,
    pageNumber,
    pageSize
  });

  return res.json(resultado);
};

export const resumo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actorId } = req.user;
  const contagem = await ResumoDeTarefasService(companyId, Number(actorId));
  return res.json({ ...contagem, lembretes: LEMBRETES_SUGERIDOS_MIN });
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const tarefa = await tarefaDaEmpresa(req.params.id, companyId);
  return res.json(tarefa);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actorId } = req.user;
  const {
    title,
    description,
    dueAt,
    remindMinutesBefore,
    recurrence,
    userId,
    ticketId,
    contactId
  } = req.body || {};

  const tarefa = await CriarTarefaService({
    companyId,
    actorId: Number(actorId),
    title,
    description,
    dueAt,
    remindMinutesBefore,
    recurrence,
    userId,
    ticketId,
    contactId
  });

  return res.status(201).json(tarefa);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    title,
    description,
    dueAt,
    remindMinutesBefore,
    recurrence,
    userId,
    ticketId,
    contactId,
    status
  } = req.body || {};

  const tarefa = await AtualizarTarefaService({
    id: req.params.id,
    companyId,
    title,
    description,
    dueAt,
    remindMinutesBefore,
    recurrence,
    userId,
    ticketId,
    contactId,
    status
  });

  return res.json(tarefa);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actorId, profile } = req.user;
  await ApagarTarefaService({
    id: req.params.id,
    companyId,
    actorId: Number(actorId),
    profile
  });
  return res.json({ message: "Tarefa removida" });
};
