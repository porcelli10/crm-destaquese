import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Setting from "../../models/Setting";
import Tag from "../../models/Tag";
import KanbanAutomation from "../../models/KanbanAutomation";
import UpdateSettingService from "../SettingServices/UpdateSettingService";
import { CHAVE_DESPAUSAR, CHAVE_HORAS, CHAVE_MINUTOS, MINUTOS_MINIMO, MINUTOS_MAXIMO } from "./DespausarAgenteInativoService";
import { logger } from "../../utils/logger";

/*
 * CONFIGURAÇÃO do CRM pela API externa (token da conexão) — 01/12/2026, Fábio: "o Rafael faz o máximo; um 2º agente
 * confere e confirma, sem o meu sim". Cerca de 35 pedidos/mês dos grupos eram configuração do CRM e iam para o Carlos.
 * Uma rota por necessidade (decisão de 30/11: API, não acesso ao servidor). Tudo é conferido contra a EMPRESA da
 * conexão; cada escrita devolve o ANTES para o Rafael poder desfazer.
 *   GET  /api/config/crm               — o que dá para mudar (leitura)
 *   POST /api/config/volta-automatica  — volta automática da IA por inatividade (Setting despausarAgente*)
 *   POST /api/kanban/automations/texto — texto de uma mensagem de automação de coluna
 *   POST /api/tags/etiqueta            — cria/ajusta etiqueta (com "segura a IA pausada")
 *   POST /api/config/mensagens-conexao — mensagem de finalização / despedida / fora do horário da conexão
 */

async function conexao(whatsappId: number) {
  const w = await Whatsapp.findByPk(whatsappId);
  if (!w) throw new AppError("Conexão não encontrada", 404);
  return w;
}

const lerJson = (s: unknown): any => {
  if (s && typeof s === "object") return s;
  try { return JSON.parse(String(s || "")); } catch { return null; }
};

/** Mensagens de texto de uma automação: índice dentro de `actions` + texto. PURA. */
export function mensagensDaAutomacao(actions: unknown): { indice: number; body: string }[] {
  const lista = lerJson(actions);
  if (!Array.isArray(lista)) return [];
  return lista.map((a: any, indice: number) => ({ a, indice }))
    .filter(({ a }) => a && a.type === "message" && typeof a.body === "string")
    .map(({ a, indice }) => ({ indice, body: a.body }));
}

/** Volta automática como o job lê: ligada só com "enabled"; minutos válidos vencem as horas. PURA. */
export function voltaAutomaticaDe(valores: Record<string, string | undefined>) {
  const min = Number(valores[CHAVE_MINUTOS]);
  const horas = Number(valores[CHAVE_HORAS]);
  return {
    ativo: valores[CHAVE_DESPAUSAR] === "enabled",
    minutos: Number.isInteger(min) && min >= MINUTOS_MINIMO && min <= MINUTOS_MAXIMO ? min : null,
    horas: Number.isInteger(horas) && horas >= 1 && horas <= 168 ? horas : null
  };
}

// ── leitura ─────────────────────────────────────────────────────────────────
export async function LerConfigCrmViaApi(whatsappId: number) {
  const w = await conexao(whatsappId);
  const { companyId } = w;
  const settings = await Setting.findAll({ where: { companyId, key: { [Op.in]: [CHAVE_DESPAUSAR, CHAVE_HORAS, CHAVE_MINUTOS] } } });
  const valores = Object.fromEntries(settings.map(s => [s.key, s.value]));
  const automacoes = await KanbanAutomation.findAll({ where: { companyId }, order: [["id", "ASC"]] });
  const tags = await Tag.findAll({ where: { companyId }, order: [["kanban", "ASC"], ["position", "ASC"], ["id", "ASC"]] });
  const nomeDaTag = new Map(tags.map(t => [t.id, t.name]));
  return {
    companyId,
    voltaAutomatica: voltaAutomaticaDe(valores),
    automacoes: automacoes.map(a => ({
      id: a.id, name: a.name, active: a.active, coluna: a.tagId ? nomeDaTag.get(a.tagId) || null : null,
      triggers: lerJson(a.triggers), mensagens: mensagensDaAutomacao(a.actions)
    })),
    etiquetas: tags.filter(t => !t.kanban).map(t => ({ id: t.id, name: t.name, color: t.color, manterAgentePausado: Boolean(t.manterAgentePausado) })),
    colunas: tags.filter(t => t.kanban).map(t => ({ id: t.id, name: t.name, pipelineId: t.pipelineId, manterAgentePausado: Boolean(t.manterAgentePausado) })),
    conexao: { id: w.id, name: w.name, complationMessage: w.complationMessage || "", farewellMessage: w.farewellMessage || "", outOfHoursMessage: w.outOfHoursMessage || "" }
  };
}

// ── volta automática da IA ──────────────────────────────────────────────────
export async function VoltaAutomaticaViaApi(whatsappId: number, b: { ativo?: unknown; horas?: unknown; minutos?: unknown }) {
  const { companyId } = await conexao(whatsappId);
  if (b.ativo === undefined && b.horas === undefined && b.minutos === undefined) throw new AppError("Informe ativo, horas ou minutos", 400);
  if (b.horas !== undefined && b.minutos !== undefined) throw new AppError("Informe horas OU minutos", 400);
  const horas = b.horas === undefined ? undefined : Number(b.horas);
  const minutos = b.minutos === undefined ? undefined : Number(b.minutos);
  if (horas !== undefined && !(Number.isInteger(horas) && horas >= 1 && horas <= 168)) throw new AppError("horas deve ser inteiro de 1 a 168", 400);
  if (minutos !== undefined && !(Number.isInteger(minutos) && minutos >= MINUTOS_MINIMO && minutos <= MINUTOS_MAXIMO)) throw new AppError(`minutos deve ser inteiro de ${MINUTOS_MINIMO} a ${MINUTOS_MAXIMO}`, 400);
  const antes = (await LerConfigCrmViaApi(whatsappId)).voltaAutomatica;
  if (b.ativo !== undefined) await UpdateSettingService({ companyId, key: CHAVE_DESPAUSAR, value: b.ativo === true ? "enabled" : "disabled" });
  // horas valem só sem minutos válidos: trocar para horas limpa os minutos
  if (horas !== undefined) { await UpdateSettingService({ companyId, key: CHAVE_HORAS, value: String(horas) }); await UpdateSettingService({ companyId, key: CHAVE_MINUTOS, value: "" }); }
  if (minutos !== undefined) await UpdateSettingService({ companyId, key: CHAVE_MINUTOS, value: String(minutos) });
  const depois = (await LerConfigCrmViaApi(whatsappId)).voltaAutomatica;
  logger.info(`[config-api] conexão ${whatsappId} (empresa ${companyId}) volta automática: ${JSON.stringify(antes)} → ${JSON.stringify(depois)}`);
  return { antes, depois };
}

// ── texto de mensagem de automação ──────────────────────────────────────────
export async function TextoAutomacaoViaApi(whatsappId: number, b: { id?: unknown; indice?: unknown; body?: unknown }) {
  const { companyId } = await conexao(whatsappId);
  const id = Number(b.id);
  const body = typeof b.body === "string" ? b.body.trim() : "";
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Informe id da automação", 400);
  if (!body || body.length > 4000) throw new AppError("body: texto de 1 a 4000 caracteres", 400);
  const a = await KanbanAutomation.findOne({ where: { id, companyId } });
  if (!a) throw new AppError("Automação não encontrada nesta empresa", 404);
  const lista = lerJson(a.actions);
  const msgs = mensagensDaAutomacao(lista);
  if (!msgs.length) throw new AppError("Esta automação não tem mensagem de texto (é template ou outra ação)", 400);
  let alvo = msgs[0];
  if (b.indice !== undefined) {
    const achou = msgs.find(m => m.indice === Number(b.indice));
    if (!achou) throw new AppError(`indice ${b.indice} não é uma mensagem de texto desta automação`, 400);
    alvo = achou;
  } else if (msgs.length > 1) throw new AppError("A automação tem mais de uma mensagem: informe indice", 400);
  const antes = alvo.body;
  lista[alvo.indice] = { ...lista[alvo.indice], body };
  await a.update({ actions: JSON.stringify(lista) });
  logger.info(`[config-api] conexão ${whatsappId} (empresa ${companyId}) mudou o texto da automação ${id} "${a.name}" (ação ${alvo.indice})`);
  return { id, name: a.name, indice: alvo.indice, antes, depois: body };
}

// ── etiqueta ────────────────────────────────────────────────────────────────
export async function EtiquetaViaApi(whatsappId: number, b: { name?: unknown; color?: unknown; manterAgentePausado?: unknown }) {
  const { companyId } = await conexao(whatsappId);
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 3 || name.length > 60) throw new AppError("name: 3 a 60 caracteres", 400);
  const color = typeof b.color === "string" && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : undefined;
  const segura = b.manterAgentePausado === undefined ? undefined : b.manterAgentePausado === true;
  const atual = await Tag.findOne({ where: { companyId, kanban: 0, name: { [Op.iLike]: name } } });
  if (atual) {
    const antes = { id: atual.id, name: atual.name, color: atual.color, manterAgentePausado: Boolean(atual.manterAgentePausado) };
    await atual.update({ ...(color ? { color } : {}), ...(segura !== undefined ? { manterAgentePausado: segura } : {}) });
    logger.info(`[config-api] conexão ${whatsappId} (empresa ${companyId}) ajustou a etiqueta "${atual.name}" (${atual.id})`);
    return { criada: false, antes, depois: { ...antes, ...(color ? { color } : {}), ...(segura !== undefined ? { manterAgentePausado: segura } : {}) } };
  }
  const nova = await Tag.create({ name, color: color || "#5C59A0", companyId, kanban: 0, manterAgentePausado: segura === true });
  logger.info(`[config-api] conexão ${whatsappId} (empresa ${companyId}) criou a etiqueta "${name}" (${nova.id})`);
  return { criada: true, antes: null, depois: { id: nova.id, name, color: nova.color, manterAgentePausado: segura === true } };
}

// ── mensagens da conexão ────────────────────────────────────────────────────
export const CAMPOS_MENSAGEM_CONEXAO = ["complationMessage", "farewellMessage", "outOfHoursMessage"] as const;

export async function MensagensConexaoViaApi(whatsappId: number, b: Record<string, unknown>) {
  const w = await conexao(whatsappId);
  const mudar: Record<string, string> = {};
  for (const c of CAMPOS_MENSAGEM_CONEXAO) if (b[c] !== undefined) {
    if (typeof b[c] !== "string" || (b[c] as string).length > 4000) throw new AppError(`${c}: texto de até 4000 caracteres ("" desliga)`, 400);
    mudar[c] = (b[c] as string).trim();
  }
  if (!Object.keys(mudar).length) throw new AppError(`Informe ${CAMPOS_MENSAGEM_CONEXAO.join(", ")}`, 400);
  const antes = Object.fromEntries(Object.keys(mudar).map(c => [c, (w as any)[c] || ""]));
  await w.update(mudar);
  logger.info(`[config-api] conexão ${whatsappId} (empresa ${w.companyId}) mudou ${Object.keys(mudar).join(", ")}`);
  return { antes, depois: mudar };
}
