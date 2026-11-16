import { Request, Response } from "express";
import AppError from "../errors/AppError";
import CamposDoCardUsadosEmTemplatesService from "../services/TemplateServices/CamposDoCardUsadosEmTemplatesService";
import KanbanAutomation from "../models/KanbanAutomation";
import Pipeline from "../models/Pipeline";
import RunEnterAutomationsService from "../services/KanbanAutomationServices/RunEnterAutomationsService";
import { invalidarCacheDeMensagemRecebida } from "../services/KanbanAutomationServices/RunMessageReceivedAutomationsService";
import ListAutomationRunsService from "../services/KanbanAutomationServices/ListAutomationRunsService";
import ExecutarRetroativamenteService, {
  alcanceRetroativo
} from "../services/KanbanAutomationServices/ExecutarRetroativamenteService";
import { logger } from "../utils/logger";
import ConversoesAutomaticasDaColunaService from "../services/MetaAdsServices/ConversoesAutomaticasDaColunaService";
import { Op } from "sequelize";
import Tag from "../models/Tag";
import Ticket from "../models/Ticket";
import TicketTag from "../models/TicketTag";
import {
  PRAZO_MINIMO_MIN,
  prazoEmMinutos,
  prazoPorExtenso
} from "../services/KanbanAutomationServices/prazoDaColuna";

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
  // Automação manda mensagem e move card sozinha: só o admin configura.
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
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
    active: active !== false,
    /*
     * A regra de tempo passa a valer AGORA. É o que mantém o passivo quieto:
     * o card só alerta se estourar o prazo depois desta data, e os que já
     * estavam parados há dias não disparam nada. Medido em 2026-09-25: 92%
     * dos cards em coluna estão lá há mais de 24h.
     */
    alertaValidoDesde: new Date()
  } as any);

  // O gatilho "mensagem recebida" lê um cache de 60s por empresa; sem isto, uma
  // automação recém-criada só começaria a disparar depois do TTL.
  invalidarCacheDeMensagemRecebida(companyId);

  return res.status(201).json(automation);
};

// PUT /kanban-automations/:id
export const update = async (req: Request, res: Response): Promise<Response> => {
  // Automação manda mensagem e move card sozinha: só o admin configura.
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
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
    ...(active !== undefined && { active }),
    /*
     * Reinicia a janela sempre que os GATILHOS mudam.
     *
     * É inofensivo e é o lado seguro: quem estava para estourar em cinco
     * minutos continua estourando depois de agora, e o passivo de quem já
     * passou segue quieto. Mudar só o nome ou as ações não reinicia nada —
     * senão renomear uma automação silenciaria os alertas em curso.
     */
    ...(triggers !== undefined && { alertaValidoDesde: new Date() })
  });

  invalidarCacheDeMensagemRecebida(companyId);

  return res.json(automation);
};

// DELETE /kanban-automations/:id
export const remove = async (req: Request, res: Response): Promise<Response> => {
  // Automação manda mensagem e move card sozinha: só o admin configura.
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { companyId } = req.user;
  const { id } = req.params;

  const automation = await KanbanAutomation.findOne({
    where: { id, companyId }
  });
  if (!automation) throw new AppError("Automação não encontrada", 404);

  await automation.destroy();

  invalidarCacheDeMensagemRecebida(companyId);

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

  /*
   * A rota aceitava qualquer `ticketId`/`tagId`: dava para disparar o
   * "ao entrar" (com template para o cliente) de uma coluna em que o card nem
   * estava, quantas vezes se quisesse — e em atendimento de outra empresa.
   */
  const [doTicket, naColuna] = await Promise.all([
    Ticket.findOne({
      where: { id: Number(ticketId), companyId },
      attributes: ["id"]
    }),
    TicketTag.findOne({
      where: { ticketId: Number(ticketId), tagId: Number(tagId) }
    })
  ]);
  if (!doTicket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }
  if (!naColuna) {
    throw new AppError("O card não está nessa coluna", 400);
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

// GET /kanban-automations/conversoes-automaticas?tagId=
//
// O que o SISTEMA já envia à Meta nesta coluna sem automação (agendamento →
// LeadSubmitted/CompleteRegistration; fechamento com valor → Purchase). O
// painel escreve isso no topo e o builder avisa quando a ação "Disparar
// conversão" repete o evento — senão a venda sai duas vezes (07/11/2026).
export const conversoesAutomaticas = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { tagId } = req.query as { [k: string]: string };
  const tag = Number(tagId);
  if (!Number.isInteger(tag) || tag <= 0) {
    // Raia "Em aberto" e id inválido: nada automático. Resposta vazia, não
    // erro — o painel chama para toda coluna que abre.
    return res.json({ agendamento: false, fechamento: false, pixel: null, conversoes: [] });
  }
  const r = await ConversoesAutomaticasDaColunaService(tag, companyId);
  return res.json(r);
};

// GET /kanban-automations/prazo-count?tagId=&minutos=
//
// Quantos cards daquela coluna JÁ passaram do prazo — e quantos ainda estão
// dentro dele. Serve ao builder antes de salvar, e o número é o que torna a
// janela honesta: sem ele, "só daqui para frente" é uma frase, e com ele é
// "384 cards já passaram de 2h e não vão alertar; 34 ainda estão dentro".
//
// O passivo é grande de verdade: medido em 2026-09-25, 13.953 dos 15.090 cards
// em coluna estão lá há mais de 24h.
export const prazoCount = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { tagId, minutos } = req.query as { [k: string]: string };

  const tag = Number(tagId);
  if (!Number.isInteger(tag) || tag <= 0) {
    throw new AppError("tagId é obrigatório", 400);
  }

  const prazo = prazoEmMinutos({ minutes: minutos });
  if (!prazo) {
    throw new AppError(
      `Informe um prazo entre ${PRAZO_MINIMO_MIN} minutos e um ano.`,
      400
    );
  }

  // A coluna é conferida contra a EMPRESA: um id solto contaria os cards do
  // quadro de outro cliente do CRM.
  const coluna = await Tag.findOne({
    where: { id: tag, companyId },
    attributes: ["id"]
  });
  if (!coluna) throw new AppError("Coluna não encontrada", 404);

  const corte = new Date(Date.now() - prazo * 60 * 1000);

  /*
   * O MESMO universo que o gatilho alcança — inclusive o card de atendimento
   * encerrado, que é metade do quadro (1.580 de 3.216, medido em 2026-09-25).
   * Contando diferente, a tela prometeria um número que o job não cumpre.
   */
  const emAndamento = {
    model: Ticket,
    as: "ticket",
    required: true,
    attributes: [],
    where: { companyId, isGroup: false }
  };

  const [jaPassaram, total] = await Promise.all([
    TicketTag.count({
      where: { tagId: tag, createdAt: { [Op.lte]: corte } },
      include: [emAndamento]
    }),
    TicketTag.count({ where: { tagId: tag }, include: [emAndamento] })
  ]);

  return res.json({
    jaPassaram,
    dentroDoPrazo: Math.max(total - jaPassaram, 0),
    total,
    prazoMinutos: prazo,
    prazo: prazoPorExtenso(prazo)
  });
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
  // O retroativo dispara para TODOS os cards da coluna de uma vez.
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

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

// GET /kanban-automations/campos-do-card — os campos do card que algum
// template de automação ou de funil usa como variável. O detalhe do card os
// mostra prontos para preencher. Leitura para qualquer usuário da empresa:
// quem preenche o card é quem atende.
export const camposDoCard = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const campos = await CamposDoCardUsadosEmTemplatesService(req.user.companyId);
  return res.json({ campos });
};
