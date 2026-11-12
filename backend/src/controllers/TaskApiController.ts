import { Request, Response } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import {
  cardsParadosParaApi,
  concluirTarefaParaApi,
  criarTarefaParaApi,
  listarResponsaveis,
  listarTarefasParaApi
} from "../services/TaskServices/TarefasParaApiService";

/**
 * Tarefas e cards parados pela API externa (`tokenAuth`, Bearer = token da
 * CONEXÃO) — para o assistente do gestor do agente.
 *
 * A empresa sai da conexão; não existe parâmetro de empresa, de propósito
 * (régua do `ChargeApiController`). `tokenAuth` SUBSTITUI o `req.params`, por
 * isso o id vem do corpo, nunca da URL.
 */
const empresaDaConexao = async (req: Request): Promise<number> => {
  const { whatsappId } = req.params as any;
  const whatsapp = await Whatsapp.findByPk(whatsappId, {
    attributes: ["id", "companyId"]
  });
  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);
  return whatsapp.companyId;
};

/** GET /api/tasks?situacao=pendentes|vencidas|hoje|concluidas|todas&telefone= */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  const { situacao, telefone } = req.query as any;
  return res.json(await listarTarefasParaApi({ companyId, situacao, telefone }));
};

/** GET /api/tasks/responsaveis — os usuários da empresa (id, nome). */
export const responsaveis = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  return res.json({ usuarios: await listarResponsaveis(companyId) });
};

/**
 * POST /api/tasks
 * body: { titulo, descricao?, prazo? (ISO), lembreteMinutos?, telefone?, responsavel? (nome) }
 */
export const store = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  const b = req.body || {};
  const tarefa = await criarTarefaParaApi({
    companyId,
    titulo: b.titulo,
    descricao: b.descricao,
    prazo: b.prazo,
    lembreteMinutos: b.lembreteMinutos,
    telefone: b.telefone,
    responsavel: b.responsavel
  });
  return res.status(201).json({ ok: true, tarefa });
};

/** POST /api/tasks/concluir  body: { id } */
export const concluir = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  const tarefa = await concluirTarefaParaApi({ companyId, id: (req.body || {}).id });
  return res.json({ ok: true, tarefa });
};

/** GET /api/kanban/stale?limite=30 — cards parados (régua do lembrete do Kanban). */
export const parados = async (req: Request, res: Response): Promise<Response> => {
  const companyId = await empresaDaConexao(req);
  const { limite } = req.query as any;
  return res.json(await cardsParadosParaApi({ companyId, limite: Number(limite) || 30 }));
};
