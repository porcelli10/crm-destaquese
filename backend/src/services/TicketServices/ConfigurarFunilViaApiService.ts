import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import Tag from "../../models/Tag";
import KanbanAutomation from "../../models/KanbanAutomation";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import { ListarTemplatesViaApi } from "./ConexaoViaApiService";
import SalvarFunilService from "../MessageFunnelServices/SalvarFunilService";
import ListarFunisService from "../MessageFunnelServices/ListarFunisService";
import { lerMapaDeVariaveis } from "../../helpers/canaisDaCampanha";
import CreateService from "../TagServices/CreateService";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import { etiquetaDeSuporteDaEmpresa } from "./EnviarParaSuporteService";
import ExecutarRetroativamenteService from "../KanbanAutomationServices/ExecutarRetroativamenteService";
import { pipelineDaConexao, garantirPipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import { createOfficialTemplate, listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import { createIaSolutionTemplate } from "../IaSolutionServices/iaSolutionApi";
import { posicionarColunaDepois } from "../KanbanServices/posicionarColuna";
import ApplyKanbanTemplateService, { ResultadoDaAplicacao } from "../KanbanServices/ApplyKanbanTemplateService";
import { DadosDaLoja } from "../KanbanServices/kanbanTemplates";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import { configDaAcao as configDaPesquisa } from "../../helpers/pesquisaPorColuna";

/*
 * ESCRITA no funil pela API externa (token da conexão) — bloco 3 do pedido do Fábio (07/10/2026): o Rafael cria
 * coluna, automação e template, sempre depois do "sim" dele. As rotas do painel exigem admin logado e não valam
 * para o token; aqui a empresa vem da conexão e TUDO (funil, coluna, template) é conferido contra ela — o painel
 * confia no admin, a API não pode confiar em ninguém.
 */

export async function empresaDaConexao(whatsappId: number) {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) throw new AppError("Não foi possível realizar a operação", 404);
  return whatsapp;
}

/*
 * `criarSeFaltar` (20/11/2026): empresa NOVA não tem funil nenhum — o "Principal" só nascia no painel (Aplicar
 * modelo / criar coluna chamam `garantirPipelinePadrao`). Pela API, o Rafael aplicava o modelo no cliente novo e
 * recebia 404 "Funil não encontrado" (Norte Cell, empresa 97, 19/11), e a montagem do funil voltava a ser manual.
 * Só quem MONTA funil (coluna e modelo) passa `true`, e só quando ninguém escolheu funil: `pipelineId` explícito
 * que não é da empresa continua 404, e excluir coluna/criar automação não inventam funil.
 */
export async function funilDaEmpresa(companyId: number, whatsappId: number, pipelineId?: number, criarSeFaltar = false) {
  const alvo = pipelineId ? Number(pipelineId) : await pipelineDaConexao(companyId, whatsappId);
  const funil = alvo ? await Pipeline.findOne({ where: { id: alvo, companyId } }) : null;
  if (funil) return funil;
  if (criarSeFaltar && !pipelineId && !alvo) {
    const criado = await garantirPipelinePadrao(companyId);
    logger.info(`[kanban-api] empresa ${companyId} não tinha funil: criado o padrão "${criado.name}" (${criado.id}) pela conexão ${whatsappId}`);
    return criado;
  }
  throw new AppError("Funil não encontrado", 404);
}

export async function colunaPorNome(companyId: number, pipelineId: number, nome: string) {
  return Tag.findOne({ where: { companyId, kanban: 1, pipelineId, name: { [Op.iLike]: nome.trim() } } });
}

// ── 1. coluna ─────────────────────────────────────────────────────────────────
export interface CriarColunaRequest {
  whatsappId: number;
  name: string;
  color?: string;
  holdsAgent?: boolean;
  pipelineId?: number;
  /** posição no quadro (0 = primeira); ausente = no fim */
  position?: number;
  /**
   * Nome da coluna que esta deve ficar LOGO DEPOIS (vence `position`). Vale também para coluna que JÁ existe:
   * é assim que se reordena pela API. Coluna `after` que não existe no funil não derruba nada — a nova vai pro
   * fim e a resposta diz `afterEncontrada: false`.
   */
  after?: string;
}

export async function CriarColunaViaApi({ whatsappId, name, color, holdsAgent, pipelineId, position, after }: CriarColunaRequest) {
  const whatsapp = await empresaDaConexao(whatsappId);
  const { companyId } = whatsapp;
  const nome = String(name || "").trim();
  if (nome.length < 3) throw new AppError("Nome da coluna precisa ter pelo menos 3 caracteres", 400);
  // "Suporte" não é coluna (2026-10-17): devolve a etiqueta da aba Suporte.
  if (ehEtiquetaDeSuporte(nome)) {
    const tag = await etiquetaDeSuporteDaEmpresa(companyId);
    logger.info(`[kanban-api] conexão ${whatsappId} pediu a coluna "Suporte": devolvida a etiqueta ${tag.id} (empresa ${companyId})`);
    return { tag, jaExistia: true, afterEncontrada: after ? false : undefined };
  }
  const funil = await funilDaEmpresa(companyId, whatsappId, pipelineId, true);
  const depoisDe = after && String(after).trim() ? await colunaPorNome(companyId, funil.id, String(after)) : null;
  const avisarReordem = () => {
    try {
      getIO().to(`company-${companyId}-mainchannel`).emit("tag", { action: "reorder" });
    } catch (e) {
      logger.warn(`[kanban-api] socket após reordenar: ${e instanceof Error ? e.message : e}`);
    }
  };
  const existente = await colunaPorNome(companyId, funil.id, nome);
  if (existente) {
    if (!depoisDe) return { tag: existente, jaExistia: true, afterEncontrada: after ? false : undefined };
    const pos = await posicionarColunaDepois(companyId, funil.id, existente.id, depoisDe.id);
    (existente as any).position = pos;
    avisarReordem();
    logger.info(`[kanban-api] conexão ${whatsappId} moveu a coluna "${existente.name}" para depois de "${depoisDe.name}" (pos ${pos})`);
    return { tag: existente, jaExistia: true, afterEncontrada: true };
  }
  const tag = await CreateService({
    name: nome,
    color: color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#A4CCCC",
    kanban: 1,
    companyId,
    pipelineId: funil.id
  });
  // Posição: o CreateService deixa 0 (cairia no começo do quadro). Fim = maior + 1, como o ApplyKanbanTemplate.
  const colunas = await Tag.findAll({ where: { companyId, kanban: 1, pipelineId: funil.id }, attributes: ["id", "position"], raw: true });
  const maior = Math.max(-1, ...colunas.filter(c => c.id !== tag.id).map(c => Number(c.position) || 0));
  const pos = position !== undefined && Number.isFinite(Number(position)) ? Math.max(0, Math.floor(Number(position))) : maior + 1;
  await tag.update({ position: pos, ...(holdsAgent ? { manterAgentePausado: true } : {}) });
  if (depoisDe) {
    (tag as any).position = await posicionarColunaDepois(companyId, funil.id, tag.id, depoisDe.id);
    avisarReordem();
  }
  try {
    getIO().to(`company-${companyId}-mainchannel`).emit("tag", { action: "create", tag });
  } catch (e) {
    logger.warn(`[kanban-api] socket após criar coluna: ${e instanceof Error ? e.message : e}`);
  }
  logger.info(`[kanban-api] conexão ${whatsappId} criou a coluna "${nome}" (tag ${tag.id}, funil ${funil.id}, pos ${tag.position})`);
  return { tag, jaExistia: false, afterEncontrada: after ? Boolean(depoisDe) : undefined };
}

// ── 2. automação ──────────────────────────────────────────────────────────────
const GATILHOS = new Set(["on_enter", "on_leave", "idle_column", "no_interaction", "recurring", "client_waiting"]);
const ACOES = new Set(["message", "template", "sms", "webhook", "add_tag", "remove_tag", "move_column", "assign_user", "delay", "create_activity", "notify", "agent_pause", "agent_resume", "agent_followup", "return_to_agent", "send_to_support", "close_ticket", "funnel", "satisfaction_survey"]);
const DIAS_EN = new Set(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);

export interface CriarAutomacaoRequest {
  whatsappId: number;
  name: string;
  description?: string;
  /** coluna por nome OU tagId; ausente = raia "Em aberto" do funil */
  column?: string;
  tagId?: number;
  pipelineId?: number;
  triggers: any[];
  actions: any[];
  respectBusinessHours?: boolean;
  active?: boolean;
  /** rodar as ações de on_enter nos cards que JÁ estão na coluna */
  retroactive?: boolean;
}

export async function CriarAutomacaoViaApi(r: CriarAutomacaoRequest) {
  const whatsapp = await empresaDaConexao(r.whatsappId);
  const { companyId } = whatsapp;
  const nome = String(r.name || "").trim();
  if (nome.length < 3) throw new AppError("Nome da automação precisa ter pelo menos 3 caracteres", 400);
  const funil = await funilDaEmpresa(companyId, r.whatsappId, r.pipelineId);

  // Coluna de destino (ou raia).
  let tag: Tag | null = null;
  if (r.tagId) {
    tag = await Tag.findOne({ where: { id: Number(r.tagId), companyId, kanban: 1 } });
    if (!tag) throw new AppError("Coluna (tagId) não encontrada nesta empresa", 404);
  } else if (r.column) {
    tag = await colunaPorNome(companyId, funil.id, String(r.column));
    if (!tag) throw new AppError(`Coluna "${r.column}" não existe no funil "${funil.name}"`, 404);
  }

  // Gatilhos.
  if (!Array.isArray(r.triggers) || !r.triggers.length) throw new AppError("Informe pelo menos um gatilho (triggers)", 400);
  const triggers = r.triggers.map((t: any) => {
    const type = String(t?.type || "");
    if (!GATILHOS.has(type)) throw new AppError(`Gatilho desconhecido: "${type}" (use on_enter, on_leave, idle_column, no_interaction, recurring, client_waiting)`, 400);
    if (type === "idle_column" || type === "no_interaction") {
      const minutes = Number(t.minutes ?? (t.days ? Number(t.days) * 1440 : NaN));
      if (!(minutes >= 5 && minutes <= 525600)) throw new AppError(`${type} precisa de "minutes" entre 5 e 525600`, 400);
      if (!tag) throw new AppError(`${type} só vale em coluna, não na raia`, 400);
      // "Sem Interação" pode incluir atendimento finalizado (includeClosed) — ver RunIdleAutomationsService.
      return { type, minutes: Math.round(minutes), ...(type === "no_interaction" && t.includeClosed === true ? { includeClosed: true } : {}) };
    }
    if (type === "client_waiting") {
      const minutes = Number(t.minutes);
      if (!(minutes >= 1 && minutes <= 10080)) throw new AppError(`client_waiting precisa de "minutes" entre 1 e 10080`, 400);
      if (!tag) throw new AppError(`client_waiting só vale em coluna, não na raia`, 400);
      return { type, minutes: Math.round(minutes) };
    }
    if (type === "recurring") {
      const weekdays = Array.isArray(t.weekdays) ? t.weekdays.map((d: any) => String(d).toLowerCase()) : [];
      if (!weekdays.length || weekdays.some((d: string) => !DIAS_EN.has(d))) throw new AppError('recurring precisa de "weekdays" (monday…sunday)', 400);
      if (!/^\d{2}:\d{2}$/.test(String(t.time || ""))) throw new AppError('recurring precisa de "time" HH:MM', 400);
      return { type, weekdays, time: String(t.time) };
    }
    return { type };
  });

  // Ações.
  if (!Array.isArray(r.actions) || !r.actions.length) throw new AppError("Informe pelo menos uma ação (actions)", 400);
  const temOficial = whatsapp.channel === "official" || whatsapp.channel === "iasolution";
  let aprovados: Set<string> | null = null;
  const actions: any[] = [];
  for (const a of r.actions) {
    const type = String(a?.type || "");
    if (!ACOES.has(type)) throw new AppError(`Ação desconhecida: "${type}"`, 400);
    if (type === "template") {
      const templateName = String(a.templateName || "").trim();
      if (!templateName) throw new AppError("ação template precisa de templateName", 400);
      if (temOficial && whatsapp.channel === "official") {
        if (!aprovados) {
          try {
            const lista = await listOfficialTemplates(whatsapp);
            aprovados = new Set(lista.filter((t: any) => t.status === "APPROVED").map((t: any) => String(t.name)));
          } catch (e) {
            logger.warn(`[kanban-api] não consegui listar templates para validar: ${e instanceof Error ? e.message : e}`);
          }
        }
        if (aprovados && !aprovados.has(templateName)) throw new AppError(`Template "${templateName}" não está APROVADO nesta conexão`, 400);
      }
      /*
       * As variáveis `{{n}}` — o mesmo mapa que o painel grava na ação:
       * { "1": { origem:"contato", campo:"primeiroNome", padrao:"tudo bem" }, "2": { origem:"card", campo:"Data de agendamento" } }.
       * Até 26/11/2026 a API guardava só nome e idioma: a automação criada por ela com um template de {{1}} saía
       * sem parâmetro e a Meta recusava (132000) em todo card. O funil de mensagens já levava o mapa (2ab31c5).
       */
      const mapa = lerMapaDeVariaveis(a.templateVariables);
      for (const [chave, cfg] of Object.entries(mapa)) {
        const origem = String((cfg as any)?.origem || "");
        if (!/^\d+$/.test(chave)) throw new AppError(`templateVariables: a chave "${chave}" precisa ser o número da variável ("1", "2"…)`, 400);
        if (!["fixo", "contato", "card"].includes(origem)) throw new AppError(`templateVariables["${chave}"]: origem precisa ser fixo, contato ou card`, 400);
        if (origem !== "fixo" && !String((cfg as any)?.campo || "").trim()) throw new AppError(`templateVariables["${chave}"]: origem ${origem} precisa de "campo"`, 400);
        if (origem === "fixo" && !String((cfg as any)?.valor || "").trim()) throw new AppError(`templateVariables["${chave}"]: origem fixo precisa de "valor"`, 400);
      }
      actions.push({ type, templateName, languageCode: String(a.languageCode || "pt_BR"), ...(Object.keys(mapa).length ? { templateVariables: mapa } : {}) });
    } else if (type === "message" || type === "sms") {
      if (!String(a.body || "").trim()) throw new AppError(`ação ${type} precisa de body`, 400);
      actions.push({ type, body: String(a.body) });
    } else if (type === "move_column") {
      let alvo: Tag | null = null;
      if (a.targetTagId) alvo = await Tag.findOne({ where: { id: Number(a.targetTagId), companyId, kanban: 1 } });
      else if (a.targetColumn) alvo = await colunaPorNome(companyId, funil.id, String(a.targetColumn));
      if (!alvo) throw new AppError("move_column precisa de targetColumn (nome) ou targetTagId válido", 400);
      actions.push({ type, targetTagId: alvo.id });
    } else if (type === "webhook") {
      if (!/^https?:\/\//.test(String(a.webhookUrl || ""))) throw new AppError("webhook precisa de webhookUrl http(s)", 400);
      actions.push({ type, webhookUrl: String(a.webhookUrl) });
    } else if (type === "delay") {
      const seconds = Number(a.seconds);
      if (!(seconds > 0 && seconds <= 86400)) throw new AppError("delay precisa de seconds (1–86400)", 400);
      actions.push({ type, seconds: Math.round(seconds) });
    } else if (type === "satisfaction_survey") {
      // Pesquisa antes do Google: template com Excelente/Boa/Pode melhorar + o link.
      const templateName = String(a.templateName || "").trim();
      if (!templateName) throw new AppError("satisfaction_survey precisa de templateName", 400);
      const cfg = configDaPesquisa(a);
      if (!cfg.googleUrl) throw new AppError("satisfaction_survey precisa de googleUrl (link de avaliação do Google)", 400);
      actions.push({
        type,
        templateName,
        languageCode: String(a.languageCode || "pt_BR"),
        googleUrl: cfg.googleUrl,
        linkPara: cfg.linkPara,
        linkParaTodos: cfg.linkParaTodos,
        naoRepetirDias: cfg.naoRepetirDias,
        atrasoDias: cfg.atrasoDias,
        horarioEnvio: cfg.horarioEnvio,
        ...(a.textoPositivo ? { textoPositivo: String(a.textoPositivo) } : {}),
        ...(a.textoNegativo ? { textoNegativo: String(a.textoNegativo) } : {}),
        ...(a.textoBoa ? { textoBoa: String(a.textoBoa) } : {})
      });
    } else if (type === "close_ticket") {
      actions.push({ type, ...(a.closeReasonId ? { closeReasonId: Number(a.closeReasonId) } : {}), ...(a.closeNote ? { closeNote: String(a.closeNote) } : {}) });
    } else if (type === "funnel") {
      // Funil de mensagens (Administração › Funis de mensagem), por nome OU id — sempre desta empresa.
      const funilMsg = a.funnelId
        ? await MessageFunnel.findOne({ where: { id: Number(a.funnelId), companyId } })
        : a.funnelName
          ? await MessageFunnel.findOne({ where: { companyId, name: { [Op.iLike]: String(a.funnelName).trim() } } })
          : null;
      if (!funilMsg) throw new AppError("funnel precisa de funnelName ou funnelId de um funil desta empresa", 400);
      actions.push({ type, funnelId: funilMsg.id });
    } else if (type === "add_tag" || type === "remove_tag") {
      const t = await Tag.findOne({ where: { id: Number(a.tagId), companyId } });
      if (!t) throw new AppError(`${type} precisa de tagId desta empresa`, 400);
      actions.push({ type, tagId: t.id });
    } else {
      actions.push({ ...a, type });
    }
  }

  const auto = await KanbanAutomation.create({
    companyId,
    tagId: tag ? tag.id : null,
    pipelineId: tag ? null : funil.id,
    name: nome,
    description: String(r.description || ""),
    triggers: JSON.stringify(triggers),
    actions: JSON.stringify(actions),
    settings: JSON.stringify({ respectBusinessHours: r.respectBusinessHours !== false }),
    active: r.active !== false,
    alertaValidoDesde: new Date()
  } as any);
  logger.info(`[kanban-api] conexão ${r.whatsappId} criou a automação "${nome}" (${auto.id}) em ${tag ? `"${tag.name}"` : "raia"}: ${triggers.map(t => t.type).join(",")} → ${actions.map(x => x.type).join(",")}`);

  let retroativo: string | null = null;
  if (r.retroactive && triggers.some(t => t.type === "on_enter")) {
    retroativo = "iniciado em segundo plano";
    ExecutarRetroativamenteService({ automationId: auto.id, companyId, actionUserId: null }).catch(e =>
      logger.warn(`[kanban-api] retroativo da automação ${auto.id}: ${e instanceof Error ? e.message : e}`)
    );
  }
  return { automation: auto, column: tag ? { id: tag.id, name: tag.name } : null, triggers, actions, retroativo };
}

// ── 3. template (Meta) ────────────────────────────────────────────────────────
export interface CriarTemplateRequest {
  whatsappId: number;
  name: string;
  category?: "UTILITY" | "MARKETING" | "AUTHENTICATION";
  language?: string;
  header?: string;
  body: string;
  footer?: string;
  buttons?: string[];
  /** exemplos para {{1}}, {{2}}… do corpo, na ordem */
  bodyExamples?: string[];
}

/** Nome do template como a Meta aceita (minúsculas, dígitos e _). */
export const nomeDeTemplate = (s: string) =>
  String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");

/** Monta `components` no formato do painel/Meta e aplica as restrições que o painel aplica. */
export function montarComponentes(r: Omit<CriarTemplateRequest, "whatsappId" | "name" | "category" | "language">) {
  const body = String(r.body || "").trim();
  if (!body) throw new AppError("Template precisa de body", 400);
  if (/\[[^\]]+\]/.test(body)) throw new AppError("Texto entre [colchetes] no corpo é recusado pela Meta — use {{1}}, {{2}}… para variáveis", 400);
  const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]));
  const nVars = vars.length ? Math.max(...vars) : 0;
  for (let i = 1; i <= nVars; i++) if (!vars.includes(i)) throw new AppError(`Variáveis do corpo precisam ser sequenciais: falta {{${i}}}`, 400);
  const exemplos = (r.bodyExamples || []).map(String);
  if (nVars && exemplos.length < nVars) throw new AppError(`Informe bodyExamples para as ${nVars} variável(is) do corpo`, 400);
  const components: any[] = [];
  const header = String(r.header || "").trim();
  if (header) {
    if (header.length > 60) throw new AppError("Cabeçalho acima de 60 caracteres", 400);
    components.push({ type: "HEADER", format: "TEXT", text: header });
  }
  components.push({ type: "BODY", text: body, ...(nVars ? { example: { body_text: [exemplos.slice(0, nVars)] } } : {}) });
  const footer = String(r.footer || "").trim();
  if (footer) {
    if (footer.length > 60) throw new AppError("Rodapé acima de 60 caracteres", 400);
    components.push({ type: "FOOTER", text: footer });
  }
  const buttons = (r.buttons || []).map(b => String(b).trim()).filter(Boolean);
  if (buttons.length) {
    if (buttons.length > 3) throw new AppError("No máximo 3 botões", 400);
    if (buttons.some(b => b.length > 25)) throw new AppError("Botão acima de 25 caracteres", 400);
    if (new Set(buttons.map(b => b.toLowerCase())).size !== buttons.length) throw new AppError("Botões repetidos", 400);
    components.push({ type: "BUTTONS", buttons: buttons.map(text => ({ type: "QUICK_REPLY", text })) });
  }
  return components;
}

export async function CriarTemplateViaApi(r: CriarTemplateRequest) {
  const whatsapp = await empresaDaConexao(r.whatsappId);
  if (whatsapp.channel !== "official" && whatsapp.channel !== "iasolution") throw new AppError("Esta conexão não suporta criação de templates (precisa ser oficial)", 400);
  if (whatsapp.channel === "official" && !whatsapp.officialWabaId) throw new AppError("A conexão oficial não tem o id da WABA gravado — reconecte pelo Facebook", 400);
  const name = nomeDeTemplate(r.name);
  if (name.length < 3) throw new AppError("Nome do template inválido", 400);
  const category = (r.category || "UTILITY").toUpperCase();
  if (!["UTILITY", "MARKETING", "AUTHENTICATION"].includes(category)) throw new AppError("Categoria precisa ser UTILITY, MARKETING ou AUTHENTICATION", 400);
  const language = String(r.language || "pt_BR");
  const components = montarComponentes(r);
  const criar = whatsapp.channel === "iasolution" ? createIaSolutionTemplate : createOfficialTemplate;
  let template: any;
  try {
    template = await criar({ whatsapp, name, category, language, components } as any);
  } catch (e: any) {
    // O motivo útil vem em response.data.error (error_user_msg); o e.message do axios é só "status code 400".
    // 17/10: nome repetido chegava ao Rafael como 400 genérico e ele retentava a cada 10 min.
    const meta = e?.response?.data?.error || {};
    const motivo = meta.error_user_msg || meta.message || (e instanceof Error ? e.message : String(e));
    logger.error(`[kanban-api] conexão ${r.whatsappId}: Meta recusou o template "${name}": ${JSON.stringify(e?.response?.data || e?.message).slice(0, 600)}`);
    throw new AppError(`Meta recusou o template: ${motivo}${meta.code ? ` (code ${meta.code}${meta.error_subcode ? `/${meta.error_subcode}` : ""})` : ""}`, 400);
  }
  logger.info(`[kanban-api] conexão ${r.whatsappId} criou o template "${name}" (${category}) — status ${template?.status || "PENDING"}`);
  return { name, category, language, status: template?.status || "PENDING", id: template?.id || null, components };
}

// ── 4. funil de mensagens ─────────────────────────────────────────────────────
export interface CriarFunilMensagensRequest {
  whatsappId: number;
  name: string;
  description?: string;
  /** para a sequência quando o lead responde (padrão: sim) */
  stopOnReply?: boolean;
  /**
   * passos: { channel:"whatsapp", delayMinutes, body? | templateName?, templateVariables? }
   * `templateVariables` = o mesmo mapa do painel: { "1": { origem:"contato", campo:"primeiroNome", padrao:"tudo bem" } }.
   * Sem ele, template com {{1}} sai sem parâmetro e a Meta recusa (132000) — em silêncio, dias depois (25/11/2026).
   */
  steps: Array<{ channel?: string; delayMinutes: number | string; body?: string; /** e-mail: assunto; ligação: nome do roteiro do agente */ subject?: string; templateName?: string; templateLanguage?: string; templateVariables?: unknown }>;
}

/**
 * Cria o funil de mensagens (a sequência que a ação "funnel" da automação dispara). IDEMPOTENTE por nome:
 * funil já existente na empresa NÃO é regravado (devolve jaExistia) — quem quiser mudar os passos edita no painel.
 * Template num passo só vale se estiver APROVADO na conexão oficial (passo com template reprovado/pendente falharia
 * no envio, em silêncio, dias depois).
 */
export async function CriarFunilMensagensViaApi(r: CriarFunilMensagensRequest) {
  const whatsapp = await empresaDaConexao(r.whatsappId);
  const { companyId } = whatsapp;
  const nome = String(r.name || "").trim();
  if (nome.length < 3) throw new AppError("Nome do funil precisa ter pelo menos 3 caracteres", 400);
  const existente = await MessageFunnel.findOne({ where: { companyId, name: { [Op.iLike]: nome } } });
  if (existente) return { funnel: existente, jaExistia: true };

  const steps = Array.isArray(r.steps) ? r.steps : [];
  const temOficial = whatsapp.channel === "official";
  const nomesDeTemplate = steps.map(s => String(s?.templateName || "").trim()).filter(Boolean);
  if (temOficial && nomesDeTemplate.length) {
    let aprovados: Set<string> | null = null;
    try {
      const lista = await listOfficialTemplates(whatsapp);
      aprovados = new Set(lista.filter((t: any) => t.status === "APPROVED").map((t: any) => String(t.name)));
    } catch (e) {
      logger.warn(`[kanban-api] não consegui listar templates para validar o funil: ${e instanceof Error ? e.message : e}`);
    }
    const faltam = aprovados ? nomesDeTemplate.filter(n => !aprovados!.has(n)) : [];
    if (faltam.length) throw new AppError(`Template(s) não APROVADO(s) nesta conexão: ${faltam.join(", ")}`, 400);
  }

  const funil = await SalvarFunilService({
    companyId,
    name: nome,
    description: r.description ?? null,
    active: true,
    stopOnReply: r.stopOnReply !== false,
    passos: steps.map(s => ({
      channel: s?.channel || "whatsapp",
      delayMinutes: s?.delayMinutes,
      body: s?.body ?? null,
      subject: s?.subject ?? null,
      templateName: s?.templateName ?? null,
      templateLanguage: s?.templateName ? s?.templateLanguage || "pt_BR" : null,
      // O SalvarFunilService confere o mapa (conferirVariaveis) e grava como texto; passo sem template não guarda mapa.
      templateVariables: s?.templateName ? s?.templateVariables ?? null : null
    }))
  });
  logger.info(`[kanban-api] conexão ${r.whatsappId} criou o funil de mensagens "${nome}" (${funil.id}) com ${steps.length} passo(s)`);
  return { funnel: funil, jaExistia: false };
}

/**
 * LEITURA dos funis de mensagem da empresa da conexão, com os passos (25/11/2026). O /api/kanban/funnel diz que a
 * coluna tem a ação "funnel", mas não o que a sequência manda; sem isto, quem configura pela API não confere o que
 * criou nem vê se outra coluna já dispara o mesmo template. Só leitura; desligados vêm junto (`active`).
 */
export async function ListarFunisMensagensViaApi(whatsappId: number) {
  const whatsapp = await empresaDaConexao(whatsappId);
  const funis = await ListarFunisService({ companyId: whatsapp.companyId, all: true });
  return funis.map((f: any) => ({
    id: f.id,
    name: f.name,
    description: f.description ?? null,
    active: Boolean(f.active),
    stopOnReply: Boolean(f.stopOnReply),
    steps: (f.steps || []).map((p: any) => ({
      position: p.position,
      channel: p.channel,
      delayMinutes: p.delayMinutes,
      active: Boolean(p.active),
      templateName: p.templateName ?? null,
      templateLanguage: p.templateLanguage ?? null,
      templateVariables: lerMapaDeVariaveis(p.templateVariables),
      body: p.body ?? null,
      media: p.media ? { id: p.media.id, name: p.media.name, mediaType: p.media.mediaType } : null
    }))
  }));
}

/**
 * TROCA do template nos passos de UM funil de mensagens (30/11/2026, Fábio: "API do CRM" em vez de acesso ao servidor).
 * Caso de origem: CB iPhones (empresa 42, 28/11) — templates de assistência numa loja que vende iPhone; os novos ficaram
 * PENDING na Meta e a troca nos funis só saiu com SQL rodado de dentro do servidor. Travas: funil da EMPRESA da conexão;
 * o novo tem de estar APROVADO na conexão (se a lista da Meta não vier, recusa — escrita não adivinha); só os passos que
 * usam exatamente `from` mudam. O idioma passa a ser o do template novo.
 */
export interface TrocarTemplateDoFunilRequest {
  whatsappId: number;
  funnelId: number;
  from: string;
  to: string;
}

export async function TrocarTemplateDoFunilViaApi(r: TrocarTemplateDoFunilRequest) {
  const whatsapp = await empresaDaConexao(r.whatsappId);
  const funnelId = Number(r.funnelId);
  const de = String(r.from || "").trim();
  const para = String(r.to || "").trim();
  if (!Number.isInteger(funnelId) || funnelId <= 0) throw new AppError("Informe funnelId", 400);
  if (!de || !para) throw new AppError("Informe from e to (nomes dos templates)", 400);
  if (de === para) throw new AppError("from e to são o mesmo template", 400);

  const funil = await MessageFunnel.findOne({ where: { id: funnelId, companyId: whatsapp.companyId } });
  if (!funil) throw new AppError("Funil não encontrado nesta empresa", 404);

  let lista: Awaited<ReturnType<typeof ListarTemplatesViaApi>>;
  try {
    lista = await ListarTemplatesViaApi(r.whatsappId);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("Não consegui conferir o template na Meta agora — tente de novo", 502);
  }
  const tpl = lista.find(t => t.name === para);
  if (!tpl) throw new AppError(`Template ${para} não existe nesta conexão`, 404);
  if (tpl.status !== "APPROVED") throw new AppError(`Template ${para} está ${tpl.status || "sem status"} na Meta — só troca por APROVADO`, 400);

  const [trocados] = await MessageFunnelStep.update(
    { templateName: para, templateLanguage: tpl.language || "pt_BR" },
    { where: { funnelId, templateName: de } }
  );
  logger.info(`[kanban-api] conexão ${r.whatsappId} trocou ${de} → ${para} (${tpl.category ?? "?"}) no funil "${funil.name}" (${funnelId}): ${trocados} passo(s)`);
  return { funnel: { id: funil.id, name: funil.name }, from: de, to: para, category: tpl.category, language: tpl.language, trocados };
}

// ── 5. modelo de pipeline inteiro (26/10/2026) ────────────────────────────────
/*
 * O botão "Aplicar modelo" do painel, pela API externa. Até aqui o Fellipe montava o funil padrão de cada cliente
 * novo à mão (subtask "Criar as tags padrão dentro do CRM, o pipeline padrão e as automações…" do ClickUp) e o
 * Rafael só CONFERIA; agora o Rafael aplica o modelo pelo token da conexão e o Fellipe só confere. Mesma regra do
 * painel: ACRESCENTA o que falta, nunca apaga nem duplica — aplicar duas vezes é inofensivo. O funil é o da
 * CONEXÃO (empresa com dois funis não ganha coluna no funil errado); `pipelineId` explícito é conferido contra a
 * empresa pelo próprio ApplyKanbanTemplateService.
 */
export interface AplicarModeloRequest {
  whatsappId: number;
  /** id do modelo (kanbanTemplates.ts); ausente = "assistencia-tecnica" */
  templateId?: string;
  pipelineId?: number;
  /** nome/endereço/link de avaliação da loja, para os templates da Meta que levam isso no texto */
  loja?: DadosDaLoja;
}

export async function AplicarModeloViaApi({ whatsappId, templateId, pipelineId, loja }: AplicarModeloRequest): Promise<ResultadoDaAplicacao & { companyId: number }> {
  const whatsapp = await empresaDaConexao(whatsappId);
  const { companyId } = whatsapp;
  const funil = await funilDaEmpresa(companyId, whatsappId, pipelineId, true);
  const resultado = await ApplyKanbanTemplateService({
    templateId: String(templateId || "assistencia-tecnica").trim(),
    companyId,
    pipelineId: funil.id,
    loja: loja && typeof loja === "object" ? loja : undefined
  });
  logger.info(`[kanban-api] conexão ${whatsappId} aplicou o modelo "${resultado.template.id}" no funil ${funil.id} (empresa ${companyId}): ${resultado.criadas.length} coluna(s) criada(s), ${resultado.automacoesCriadas.length} automação(ões), ${resultado.templatesCriados.length} template(s)`);
  return { ...resultado, companyId };
}
