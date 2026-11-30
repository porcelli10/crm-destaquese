import { Request, Response } from "express";
import AppError from "../errors/AppError";
import MoveKanbanCardService from "../services/TicketServices/MoveKanbanCardService";
import GetKanbanLeadService from "../services/TicketServices/GetKanbanLeadService";
import CriarCardNoKanbanService from "../services/TicketServices/CriarCardNoKanbanService";
import ListarColunasViaApiService from "../services/TicketServices/ListarColunasViaApiService";
import DefinirPapelDaColunaViaApiService from "../services/TagServices/DefinirPapelDaColunaViaApiService";
import ListarMensagensViaApiService from "../services/TicketServices/ListarMensagensViaApiService";
import ListarFunilViaApiService from "../services/TicketServices/ListarFunilViaApiService";
import { ListarCardsDoFunilViaApi, DefinirEtiquetasDoCardViaApi } from "../services/TicketServices/CarteiraViaApiService";
import { CriarColunaViaApi, CriarAutomacaoViaApi, CriarTemplateViaApi, CriarFunilMensagensViaApi, ListarFunisMensagensViaApi, TrocarTemplateDoFunilViaApi, AplicarModeloViaApi } from "../services/TicketServices/ConfigurarFunilViaApiService";
import { ExcluirColunaViaApi } from "../services/TicketServices/ExcluirColunaViaApiService";
import { getIO } from "../libs/socket";
import { InfoDaConexaoViaApi, ListarTemplatesViaApi, AtivarAutomacaoViaApi } from "../services/TicketServices/ConexaoViaApiService";
import FinalizarPelaIaViaApiService from "../services/TicketServices/FinalizarPelaIaViaApiService";

/**
 * API externa (autenticada pelo token da CONEXÃO via tokenAuth): move um card
 * (ticket) para uma coluna do pipeline (tag kanban).
 *
 * POST /api/kanban/move
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number?, ticketId?, column?, tagId? }
 *   - identifica o card por ticketId ou pelo número (atendimento ativo)
 *   - identifica a coluna por nome (column) ou tagId; column "Em aberto"
 *     tira o card do funil (raia padrão), que não é etiqueta
 */
export const moveViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, ticketId, column, tagId } = req.body as {
    number?: string;
    ticketId?: number;
    column?: string;
    tagId?: number;
  };

  const { ticket, column: target } = await MoveKanbanCardService({
    whatsappId,
    number,
    ticketId,
    column,
    tagId
  });

  return res.status(200).json({
    message: target ? "Card movido com sucesso" : "Card tirado do funil (Em aberto)",
    ticketId: ticket.id,
    column: target ? { id: target.id, name: target.name } : null
  });
};

/**
 * API externa (token da CONEXÃO): puxa as informações do lead (card).
 *
 * GET /api/kanban/lead?number=... | ?ticketId=...
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * retorna: { id, column, number, name }
 */
export const getLeadViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, ticketId } = req.query as {
    number?: string;
    ticketId?: string;
  };

  const lead = await GetKanbanLeadService({
    whatsappId,
    number,
    ticketId: ticketId ? Number(ticketId) : undefined
  });

  return res.status(200).json(lead);
};

/**
 * API externa (token da CONEXÃO): CRIA um card no Kanban — contato,
 * atendimento e coluna de uma vez. É o passo anterior ao `/api/kanban/move`,
 * que só move o que já existe.
 *
 * POST /api/kanban/card
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number, name?, email?, column? | tagId?, pipeline? | pipelineId?,
 *         value?, fields? }
 *   - number: telefone com DDD (o 55 é acrescentado quando falta)
 *   - column/tagId: coluna de destino; sem ela o card nasce na raia padrão
 *   - pipeline/pipelineId: funil; sem ele vale o da conexão
 *   - fields: { "Origem": "Site" } ou [{ name, value }]
 * retorna: { ticketId, uuid, contactId, jaExistia, column, pipelineId }
 */
export const createViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const {
    number,
    name,
    email,
    column,
    tagId,
    pipeline,
    pipelineId,
    value,
    fields
  } = req.body as {
    number?: string;
    name?: string;
    email?: string;
    column?: string;
    tagId?: number;
    pipeline?: string;
    pipelineId?: number;
    value?: number | string;
    fields?: Record<string, unknown> | { name: string; value: unknown }[];
  };

  if (!number) {
    throw new AppError("Informe o número (number) do lead", 400);
  }

  const resultado = await CriarCardNoKanbanService({
    whatsappId,
    number: String(number),
    name,
    email,
    column,
    tagId,
    pipeline,
    pipelineId,
    value,
    fields
  });

  return res.status(resultado.jaExistia ? 200 : 201).json({
    message: resultado.jaExistia
      ? "Card já existia e foi atualizado"
      : "Card criado com sucesso",
    ticketId: resultado.ticket.id,
    uuid: resultado.ticket.uuid,
    contactId: resultado.contactId,
    jaExistia: resultado.jaExistia,
    column: resultado.column,
    pipelineId: resultado.pipelineId
  });
};

/**
 * API externa (token da CONEXÃO): as colunas do funil, na ordem do quadro.
 *
 * GET /api/kanban/columns[?pipelineId=...]
 * retorna: { pipeline, defaultLane, columns[{id,name,color,position,holdsAgent}], pipelines[] }
 */
export const listColumnsViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { pipelineId } = req.query as { pipelineId?: string };

  const colunas = await ListarColunasViaApiService({
    whatsappId,
    pipelineId: pipelineId ? Number(pipelineId) : undefined
  });

  return res.status(200).json(colunas);
};

/** POST /api/kanban/columns/papel { tagId, papel } → { id, name, papel } */
export const setColumnRoleViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { tagId, papel } = req.body as { tagId?: number | string; papel?: string | null };
  if (!tagId || !Number.isInteger(Number(tagId))) {
    throw new AppError("tagId é obrigatório", 400);
  }
  const coluna = await DefinirPapelDaColunaViaApiService({
    whatsappId,
    tagId: Number(tagId),
    papel
  });
  return res.status(200).json(coluna);
};

/**
 * API externa (token da CONEXÃO): as últimas mensagens de um card com o
 * `ack` (status de entrega do WhatsApp).
 *
 * GET /api/kanban/messages?number=... | ?ticketId=... [&limit=50]
 * retorna: { ticketId, number, total, messages[{id,fromMe,body,mediaType,ack,read,failureReason,createdAt}] }
 */
export const listMessagesViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, ticketId, limit } = req.query as {
    number?: string;
    ticketId?: string;
    limit?: string;
  };

  const mensagens = await ListarMensagensViaApiService({
    whatsappId,
    number,
    ticketId: ticketId ? Number(ticketId) : undefined,
    limit: limit ? Number(limit) : undefined
  });

  return res.status(200).json(mensagens);
};

/**
 * API externa (token da CONEXÃO): o funil com números — cards por coluna, tempo
 * parado, entradas/saídas, automações (gatilhos, ações, execuções) e
 * fechamentos por ganho/perda na janela.
 *
 * GET /api/kanban/funnel[?pipelineId=...&dias=30]
 */
export const funnelViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { pipelineId, dias } = req.query as { pipelineId?: string; dias?: string };
  const funil = await ListarFunilViaApiService({
    whatsappId,
    pipelineId: pipelineId ? Number(pipelineId) : undefined,
    dias: dias ? Number(dias) : undefined
  });
  return res.status(200).json(funil);
};

// ── ESCRITA no funil pela API externa (bloco 3, 07/10/2026) ──────────────────
/** POST /api/kanban/columns  body: { name, color?, holdsAgent?, pipelineId?, position?, after? } — `after` = logo depois desta coluna (reordena a que já existe) */
export const createColumnViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { name, color, holdsAgent, pipelineId, position, after } = req.body || {};
  const { tag, jaExistia, afterEncontrada } = await CriarColunaViaApi({ whatsappId, name, color, holdsAgent: holdsAgent === true, pipelineId, position, after });
  return res.status(jaExistia ? 200 : 201).json({
    message: jaExistia ? (afterEncontrada ? "Coluna já existia — reposicionada" : "Coluna já existia") : "Coluna criada",
    jaExistia,
    ...(afterEncontrada !== undefined ? { afterEncontrada } : {}),
    column: { id: tag.id, name: tag.name, color: tag.color, position: tag.position, holdsAgent: Boolean(tag.manterAgentePausado), pipelineId: tag.pipelineId }
  });
};

/** DELETE /api/kanban/columns  body: { column?|tagId?, pipelineId?, moveTo? } — com card dentro só sai com moveTo (cards vão antes, pelo caminho do arrastar) */
export const deleteColumnViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = { ...(req.query || {}), ...(req.body || {}) } as { column?: string; tagId?: number | string; pipelineId?: number; moveTo?: string };
  const r = await ExcluirColunaViaApi({ whatsappId, column: b.column, tagId: b.tagId, pipelineId: b.pipelineId ? Number(b.pipelineId) : undefined, moveTo: b.moveTo });
  return res.status(200).json({
    message: "Coluna excluída",
    column: r.coluna,
    cardsMovidos: r.lote ? r.lote.ok + r.lote.semMudanca : 0,
    ...(r.destino ? { destino: r.destino } : {})
  });
};

/** POST /api/kanban/automations  body: { name, description?, column?|tagId?, pipelineId?, triggers[], actions[], respectBusinessHours?, active?, retroactive? } */
export const createAutomationViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = req.body || {};
  const r = await CriarAutomacaoViaApi({
    whatsappId, name: b.name, description: b.description, column: b.column, tagId: b.tagId, pipelineId: b.pipelineId,
    triggers: b.triggers, actions: b.actions, respectBusinessHours: b.respectBusinessHours, active: b.active, retroactive: b.retroactive === true
  });
  return res.status(201).json({
    message: "Automação criada",
    automation: { id: r.automation.id, name: r.automation.name, active: r.automation.active, column: r.column, triggers: r.triggers, actions: r.actions, retroativo: r.retroativo }
  });
};

/** POST /api/kanban/templates  body: { name, category?, language?, header?, body, footer?, buttons?, bodyExamples? } */
export const createTemplateViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = req.body || {};
  const t = await CriarTemplateViaApi({ whatsappId, name: b.name, category: b.category, language: b.language, header: b.header, body: b.body, footer: b.footer, buttons: b.buttons, bodyExamples: b.bodyExamples });
  return res.status(201).json({ message: "Template enviado para aprovação da Meta", template: t });
};

/** POST /api/kanban/funnels  body: { name, description?, stopOnReply?, steps:[{channel?, delayMinutes, body? | templateName?}] } */
export const createMessageFunnelViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = req.body || {};
  const r = await CriarFunilMensagensViaApi({ whatsappId, name: b.name, description: b.description, stopOnReply: b.stopOnReply, steps: b.steps });
  return res.status(r.jaExistia ? 200 : 201).json({
    message: r.jaExistia ? "Funil já existia" : "Funil criado",
    jaExistia: r.jaExistia,
    funnel: { id: r.funnel.id, name: r.funnel.name }
  });
};

/** GET /api/kanban/funnels — os funis de mensagem da empresa da conexão, com os passos (só leitura) */
export const listMessageFunnelsViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  return res.status(200).json({ funnels: await ListarFunisMensagensViaApi(whatsappId) });
};

/** POST /api/kanban/funnels/template  body: { funnelId, from, to } — troca o template dos passos (só por APROVADO) */
export const swapFunnelTemplateViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = req.body || {};
  return res.status(200).json(await TrocarTemplateDoFunilViaApi({ whatsappId, funnelId: b.funnelId, from: b.from, to: b.to }));
};

// ── Botão "Recuperação de orçamento" do sistema de agentes (16/10/2026) ──────
/** GET /api/kanban/connection — canal, se aceita template e se há webhook do agente cobrindo a conexão */
export const connectionInfoViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  return res.status(200).json(await InfoDaConexaoViaApi(whatsappId));
};

/** GET /api/kanban/templates — templates da conexão com o status na Meta (APPROVED/PENDING/REJECTED…) */
export const listTemplatesViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  return res.status(200).json({ templates: await ListarTemplatesViaApi(whatsappId) });
};

/**
 * POST /api/kanban/automations/active  body: { automationId, active: boolean }
 * O id vai no CORPO e não na rota: o `tokenAuth` reescreve `req.params` inteiro com `{ whatsappId }`.
 */
export const setAutomationActiveViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { automationId, active } = req.body || {};
  if (!Number(automationId)) throw new AppError("Informe automationId", 400);
  if (typeof active !== "boolean") throw new AppError("Informe active: true ou false", 400);
  return res.status(200).json({ automation: await AtivarAutomacaoViaApi(whatsappId, Number(automationId), active) });
};

/**
 * API externa (token da CONEXÃO): todos os cards de um funil, com coluna,
 * valor e etiquetas comuns — para quem sincroniza o funil inteiro (carteira).
 *
 * GET /api/kanban/cards?pipelineId=...
 * retorna: { pipeline:{id,name}, cards[{ticketId,number,name,value,status,column,tags,updatedAt}] }
 */
export const listCardsViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { pipelineId } = req.query as { pipelineId?: string };
  if (!pipelineId || !Number.isInteger(Number(pipelineId))) {
    throw new AppError("pipelineId é obrigatório", 400);
  }
  const r = await ListarCardsDoFunilViaApi({ whatsappId, pipelineId: Number(pipelineId) });
  return res.status(200).json(r);
};

/**
 * API externa (token da CONEXÃO): valor e etiquetas comuns de UM card, pelo
 * ticketId (o /api/tags/add escolhe o atendimento mais recente do contato).
 *
 * POST /api/kanban/card/update { ticketId, value?, add?: string[], remove?: string[], colors?: {nome: cor} }
 * retorna: { ticketId, value?, added[], removed[] }
 */
export const updateCardViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { ticketId, value, add, remove, colors } = req.body as {
    ticketId?: number | string;
    value?: number | string | null;
    add?: string[];
    remove?: string[];
    colors?: Record<string, string>;
  };
  if (!ticketId || !Number.isInteger(Number(ticketId))) {
    throw new AppError("ticketId é obrigatório", 400);
  }
  const r = await DefinirEtiquetasDoCardViaApi({
    whatsappId,
    ticketId: Number(ticketId),
    value,
    add,
    remove,
    colors: colors && typeof colors === "object" ? colors : {}
  });
  return res.status(200).json(r);
};

/**
 * API externa (token da CONEXÃO): aplica um modelo de pipeline inteiro — colunas, automações de template e os
 * templates da Meta — igual ao botão "Aplicar modelo" do painel (26/10/2026: o Rafael monta o funil padrão do
 * cliente novo; antes era o Fellipe, coluna por coluna).
 *
 * POST /api/kanban/templates/apply
 * body: { templateId?: "assistencia-tecnica" | "funil-de-vendas", pipelineId?, loja?: { loja, endereco, linkGoogle } }
 * retorna o que foi criado E o que foi pulado (aplicar de novo não duplica nada).
 */
export const applyTemplateViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const b = req.body || {};
  const r = await AplicarModeloViaApi({
    whatsappId,
    templateId: b.templateId,
    pipelineId: Number(b.pipelineId) || undefined,
    loja: b.loja && typeof b.loja === "object" ? b.loja : undefined
  });
  // Mesmo aviso do painel: quem está com o quadro aberto recarrega só se algo mudou de fato.
  if (r.criadas.length) {
    try {
      getIO().to(`company-${r.companyId}-mainchannel`).emit("tag", { action: "create", tag: r.criadas[r.criadas.length - 1] });
    } catch (e) {
      // socket é conforto, não requisito: o modelo já foi aplicado
    }
  }
  return res.status(200).json({
    message: r.criadas.length || r.automacoesCriadas.length || r.templatesCriados.length ? "Modelo aplicado" : "Modelo já estava aplicado",
    template: r.template,
    criadas: r.criadas.map(t => t.name),
    puladas: r.puladas,
    automacoesCriadas: r.automacoesCriadas,
    automacoesPuladas: r.automacoesPuladas,
    automacoesAguardandoTemplate: r.automacoesAguardandoTemplate || [],
    templatesCriados: r.templatesCriados,
    templatesPulados: r.templatesPulados,
    templatesPendentes: r.templatesPendentes
  });
};

/**
 * API externa (token da CONEXÃO): o agente de IA finaliza a conversa que ele
 * resolveu. Recusa (200, `finalizado: false` + motivo) o que a equipe trata.
 * Ver FinalizarPelaIaViaApiService.
 *
 * POST /api/tickets/finalizar-ia  { number, motivo? }
 */
export const finalizarPelaIaViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, motivo } = req.body as { number?: string; motivo?: string };
  if (!number) throw new AppError("Informe o número", 400);

  const resultado = await FinalizarPelaIaViaApiService({
    whatsappId: Number(whatsappId),
    number: String(number),
    motivo
  });
  return res.status(200).json(resultado);
};
