import { Request, Response } from "express";
import AppError from "../errors/AppError";
import KanbanAutomation from "../models/KanbanAutomation";
import Pipeline from "../models/Pipeline";
import RunEnterAutomationsService from "../services/KanbanAutomationServices/RunEnterAutomationsService";
import ListAutomationRunsService from "../services/KanbanAutomationServices/ListAutomationRunsService";
import ExecutarRetroativamenteService, {
  alcanceRetroativo
} from "../services/KanbanAutomationServices/ExecutarRetroativamenteService";
import { logger } from "../utils/logger";

// GET /kanban-automations?tagId=        — as de uma coluna
// GET /kanban-automations?raia=1&pipelineId=  — as da raia "Em aberto" do funil
// GET /kanban-automations               — todas (o quadro conta por coluna)
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { tagId, raia, pipelineId } = req.query as {
    tagId?: string;
    raia?: string;
    pipelineId?: string;
  };

  const where: any = { companyId };
  if (raia) {
    where.tagId = null;
    where.pipelineId = Number(pipelineId) || null;
  } else if (tagId) {
    where.tagId = Number(tagId);
  }

  const automations = await KanbanAutomation.findAll({
    where,
    order: [["id", "ASC"]]
  });

  return res.json(automations);
};

const asJson = (v: any) =>
  v === undefined ? undefined : typeof v === "string" ? v : JSON.stringify(v);

// POST /kanban-automations
export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    tagId,
    pipelineId,
    name,
    description,
    triggers,
    actions,
    settings,
    active,
    // legado
    trigger,
    action,
    config
  } = req.body;

  /*
   * Sem `tagId` a automação é da RAIA "Em aberto", e aí o funil é obrigatório
   * — e conferido contra a empresa, senão um id solto penduraria a automação
   * na raia do funil de outro cliente do CRM.
   */
  let raiaDoFunil: number | null = null;
  if (!tagId) {
    if (!pipelineId) {
      throw new AppError("Informe tagId (coluna) ou pipelineId (raia Em aberto)", 400);
    }
    const funil = await Pipeline.findOne({
      where: { id: Number(pipelineId), companyId },
      attributes: ["id"]
    });
    if (!funil) throw new AppError("Funil não encontrado", 404);
    raiaDoFunil = funil.id;
  }

  // Aceita o schema novo (triggers/actions) ou o legado (trigger/action).
  const isNew = Array.isArray(triggers) || Array.isArray(actions);
  if (!isNew && (!trigger || !action)) {
    throw new AppError(
      "Informe triggers/actions (novo) ou trigger/action (legado)",
      400
    );
  }

  const automation = await KanbanAutomation.create({
    companyId,
    tagId: tagId || null,
    pipelineId: raiaDoFunil,
    name: name || null,
    description: description || null,
    triggers: asJson(triggers) || null,
    actions: asJson(actions) || null,
    settings: asJson(settings) || null,
    trigger: trigger || null,
    action: action || null,
    config: asJson(config) || null,
    active: active !== false
  } as any);

  return res.status(201).json(automation);
};

// PUT /kanban-automations/:id
export const update = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { id } = req.params;
  const {
    name,
    description,
    triggers,
    actions,
    settings,
    active,
    trigger,
    action,
    config
  } = req.body;

  const automation = await KanbanAutomation.findOne({
    where: { id, companyId }
  });
  if (!automation) throw new AppError("Automação não encontrada", 404);

  await automation.update({
    ...(name !== undefined && { name }),
    ...(description !== undefined && { description }),
    ...(triggers !== undefined && { triggers: asJson(triggers) }),
    ...(actions !== undefined && { actions: asJson(actions) }),
    ...(settings !== undefined && { settings: asJson(settings) }),
    ...(trigger !== undefined && { trigger }),
    ...(action !== undefined && { action }),
    ...(config !== undefined && { config: asJson(config) }),
    ...(active !== undefined && { active })
  });

  return res.json(automation);
};

// DELETE /kanban-automations/:id
export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { id } = req.params;

  const automation = await KanbanAutomation.findOne({
    where: { id, companyId }
  });
  if (!automation) throw new AppError("Automação não encontrada", 404);

  await automation.destroy();

  return res.json({ message: "Automação removida" });
};

// POST /kanban-automations/trigger  body: { ticketId, tagId }
// Chamado pelo frontend após mover um card para uma coluna.
export const trigger = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id: actionUserId } = req.user;
  const { ticketId, tagId, sourceTagId } = req.body;

  if (!ticketId || !tagId) {
    throw new AppError("ticketId e tagId são obrigatórios", 400);
  }

  // Entrada na coluna de destino (best-effort, não bloqueia a resposta)
  // Quem arrastou vai junto: é o que impede o aviso de painel de anunciar a
  // essa pessoa o clique que ela acabou de dar.
  RunEnterAutomationsService({
    ticketId: Number(ticketId),
    tagId: Number(tagId),
    companyId,
    event: "on_enter",
    actionUserId: Number(actionUserId) || null
  });

  // Saída da coluna de origem (se informada)
  if (sourceTagId && Number(sourceTagId) !== Number(tagId)) {
    RunEnterAutomationsService({
      ticketId: Number(ticketId),
      tagId: Number(sourceTagId),
      companyId,
      event: "on_leave",
      actionUserId: Number(actionUserId) || null
    });
  }

  return res.json({ message: "Automações disparadas" });
};

// GET /kanban-automations/runs — as execuções, para a gaveta do Kanban.
//
// A empresa vem SEMPRE do token, nunca da query: um `companyId` aceito daí
// deixaria qualquer usuário logado ler o que as automações de outro cliente do
// CRM fizeram, com o nome dos contatos dele junto.
export const runs = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { tagId, automationId, status, from, to, searchParam, pageNumber, ticketId } =
    req.query as { [k: string]: string };

  const dados = await ListAutomationRunsService({
    companyId,
    ticketId,
    tagId,
    automationId,
    status,
    from,
    to,
    searchParam,
    pageNumber
  });

  return res.json(dados);
};

// GET /kanban-automations/retroactive-count?tagId=  |  ?pipelineId= (raia)
//
// Quantos cards a execução retroativa alcançaria numa coluna. Serve ao builder
// ANTES de salvar: a automação nova ainda não tem id, e o número é o que faz o
// interruptor deixar de ser abstrato — "executar em 47 cards" é uma decisão,
// "executar retroativamente" é uma frase.
export const retroactiveCount = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { tagId, pipelineId } = req.query as { [k: string]: string };

  const tag = tagId ? Number(tagId) : null;
  const funil = pipelineId ? Number(pipelineId) : null;
  if (!tag && !funil) {
    throw new AppError("tagId ou pipelineId é obrigatório", 400);
  }

  const alcance = await alcanceRetroativo(companyId, tag, funil);
  return res.json(alcance);
};

// POST /kanban-automations/:id/run-retroactive
//
// Roda a automação nos cards que JÁ estão na coluna. Começa e responde na
// hora: em série, 200 cards com template levam minutos, e uma requisição
// desse tamanho morreria no timeout do Traefik com o trabalho pela metade e
// sem resposta. O que aconteceu com cada card fica na gaveta de execuções
// (gatilho "retroativo"). A promessa solta tem `catch` porque rejeição não
// tratada derruba o processo.
export const runRetroactive = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id: actionUserId } = req.user;
  const { id } = req.params;

  const automation = await KanbanAutomation.findOne({
    where: { id, companyId }
  });
  if (!automation) throw new AppError("Automação não encontrada", 404);

  const alcance = await alcanceRetroativo(
    companyId,
    automation.tagId ?? null,
    automation.pipelineId ?? null
  );

  if (alcance.elegiveis > 0) {
    ExecutarRetroativamenteService({
      automationId: automation.id,
      companyId,
      actionUserId: Number(actionUserId) || null
    }).catch(err =>
      logger.error(
        `[KanbanAutomation] retroativo (auto ${automation.id}) falhou: ${
          err?.message || err
        }`
      )
    );
  }

  return res.json({ iniciado: alcance.elegiveis > 0, ...alcance });
};
