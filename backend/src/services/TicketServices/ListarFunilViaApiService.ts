import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import { NOME_DE_FECHAMENTO_RE, NOME_NEGADO_RE } from "../ReportService/fechamentoPorOrigem";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import TicketEvent from "../../models/TicketEvent";
import TicketCloseReason from "../../models/TicketCloseReason";
import KanbanAutomation from "../../models/KanbanAutomation";
import KanbanAutomationRun from "../../models/KanbanAutomationRun";
import KanbanListService from "../TagServices/KanbanListService";
import { parseJson } from "../KanbanAutomationServices/acoesDaAutomacao";
import { pipelineDaConexao, NOME_PADRAO_DA_RAIA } from "../PipelineServices/ResolverPipelineService";

interface Request {
  whatsappId: number;
  pipelineId?: number;
  /** janela dos movimentos/execuções/fechamentos (padrão 30, teto 180) */
  dias?: number;
}

export interface ColunaDoFunil {
  id: number | null;
  name: string;
  position: number;
  holdsAgent: boolean;
  /** cards (atendimentos abertos/pendentes) na coluna agora */
  cards: number;
  /** dias médios que os cards de agora estão parados na coluna */
  paradoMedioDias: number | null;
  /** dias do card mais antigo da coluna */
  maisAntigoDias: number | null;
  /** quantos MOVIMENTOS de entrada na coluna na janela (evento column_changed) — o card que sai e volta conta de novo */
  entradas: number;
  /** quantos cards DISTINTOS entraram na coluna na janela */
  entradasCards: number;
  /** quantos cards SAÍRAM da coluna na janela */
  saidas: number;
  /** é coluna de fechamento (marcada no funil, papel "closed" ou nome de fechamento — pode haver várias) — conta venda e dispara a conversão */
  fechamento: boolean;
}

export interface AutomacaoDoFunil {
  id: number;
  name: string;
  active: boolean;
  column: { id: number; name: string } | null;
  /** tipos de gatilho: on_enter, on_leave, idle_column, no_interaction, recurring… */
  triggers: string[];
  /** ações resumidas: template:<nome>, message, webhook, move_column:<coluna>, … */
  actions: string[];
  settings: Record<string, unknown> | null;
  /** execuções na janela */
  runs: { total: number; sucesso: number; parcial: number; falha: number };
  lastRunAt: Date | null;
}

export interface FunilDaApi {
  /** `closedTagId` null = funil SEM coluna de fechamento configurada (o relatório avisa em vez de mostrar zero) */
  pipeline: { id: number; name: string; closedTagId: number | null } | null;
  dias: number;
  columns: ColunaDoFunil[];
  automations: AutomacaoDoFunil[];
  /** fechamentos na janela, por resultado do motivo */
  fechados: { total: number; ganho: number; perda: number; neutro: number; semMotivo: number };
  /**
   * Cards DISTINTOS que entraram em ALGUMA coluna de fechamento na janela. É o "serviços fechados" do relatório
   * semanal: somar `entradas` contava movimento, e o card que ia ao pós-venda e voltava (ou passava por duas colunas
   * de fechamento) entrava duas vezes — IBTECH, 13 a 19/11/2026: 307 movimentos em "5 - FINALIZADO" para 267 cards.
   */
  cardsEmFechamento: number;
}

const DIAS_PADRAO = 30;
const DIAS_MAX = 180;
const dias = (ms: number) => Math.round((ms / 864e5) * 10) / 10;

/**
 * O funil "com números" pela API externa (token da conexão): colunas com
 * quantos cards, há quanto tempo parados, entradas/saídas na janela; as
 * automações de cada coluna com gatilhos, ações e execuções; fechamentos por
 * ganho/perda. É a leitura que o Rafael (assistente) usa para dizer se o
 * funil é coerente e se as automações estão rodando — bloco 1 do pedido do
 * Fábio em 07/10/2026. Só leitura.
 */
const ListarFunilViaApiService = async ({ whatsappId, pipelineId, dias: diasPedidos }: Request): Promise<FunilDaApi> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) throw new AppError("Não foi possível realizar a operação", 404);
  const { companyId } = whatsapp;
  const janela = Math.min(Math.max(Number(diasPedidos) || DIAS_PADRAO, 1), DIAS_MAX);
  const desde = new Date(Date.now() - janela * 864e5);
  const agora = Date.now();

  const alvo = pipelineId ? Number(pipelineId) : await pipelineDaConexao(companyId, whatsappId);
  const funil = alvo ? await Pipeline.findOne({ where: { id: alvo, companyId }, attributes: ["id", "name", "defaultLaneName", "closedTagId"] }) : null;
  if (pipelineId && !funil) throw new AppError("Funil não encontrado", 404);
  const tags = alvo ? await KanbanListService({ companyId, pipelineId: alvo }) : [];
  const tagIds = tags.map(t => t.id);
  const nomeDaTag = new Map<number, string>(tags.map(t => [t.id, t.name]));

  // Cards abertos/pendentes da empresa (ids) — base para contar por coluna e a raia.
  //
  // A MESMA régua do quadro (`ListTicketsServiceKanban` + filtro de grupo da tela): conversa importada do celular
  // (`importedHistory`) e grupo não são lead e a tela do Kanban não os mostra. Sem isto a raia "Em aberto" contava
  // o que ninguém vê — Jacell, 27/10/2026: a API dizia 1.123 e o quadro 14 (1.104 importados `pending` sem coluna);
  // o relatório semanal do Rafael levou o 1.123 ao grupo e a loja contestou.
  const abertos = await Ticket.findAll({
    where: {
      companyId,
      status: { [Op.in]: ["open", "pending"] },
      importedHistory: false,
      isGroup: false,
      ...(alvo ? { [Op.or]: [{ pipelineId: alvo }, { pipelineId: null }] } : {})
    },
    attributes: ["id"],
    raw: true
  });
  const abertosIds = new Set(abertos.map(t => t.id));

  const vinculos = tagIds.length
    ? await TicketTag.findAll({ where: { tagId: { [Op.in]: tagIds } }, attributes: ["ticketId", "tagId", "createdAt"], raw: true })
    : [];
  const porColuna = new Map<number, number[]>(); // tagId → idades (ms) dos cards abertos
  const comColuna = new Set<number>();
  for (const v of vinculos) {
    if (!abertosIds.has(v.ticketId)) continue;
    comColuna.add(v.ticketId);
    const lista = porColuna.get(v.tagId) || [];
    lista.push(agora - new Date(v.createdAt as any).getTime());
    porColuna.set(v.tagId, lista);
  }

  // Movimentos na janela (fotografia do evento: toTagId/fromTagId).
  const movimentos = await TicketEvent.findAll({
    where: { companyId, type: "column_changed", createdAt: { [Op.gte]: desde } },
    attributes: ["ticketId", "payload"],
    raw: true
  });
  const entradas = new Map<number, number>();
  const saidas = new Map<number, number>();
  const cardsQueEntraram = new Map<number, Set<number>>(); // tagId → tickets distintos que entraram
  for (const m of movimentos) {
    const p = (m as any).payload || {};
    if (p.toTagId) entradas.set(p.toTagId, (entradas.get(p.toTagId) || 0) + 1);
    if (p.toTagId && (m as any).ticketId) {
      const cards = cardsQueEntraram.get(p.toTagId) || new Set<number>();
      cards.add((m as any).ticketId);
      cardsQueEntraram.set(p.toTagId, cards);
    }
    if (p.fromTagId) saidas.set(p.fromTagId, (saidas.get(p.fromTagId) || 0) + 1);
  }

  // A mesma régua de `EH_COLUNA_DE_FECHAMENTO` (relatório e conversão): a
  // marcada no funil, papel 'closed' ou nome de fechamento; 'lost' nunca. O
  // funil pode ter VÁRIAS colunas de fechamento.
  const ehFechamento = (t: any): boolean => {
    const papel = t.papel ?? null;
    if (papel === "lost") return false;
    if (funil && funil.closedTagId === t.id) return true;
    if (papel === "closed") return true;
    if (papel !== null) return false;
    const nome = String(t.name || "").trim().toLowerCase();
    return new RegExp(NOME_DE_FECHAMENTO_RE).test(nome) && !new RegExp(NOME_NEGADO_RE).test(nome);
  };

  const columns: ColunaDoFunil[] = tags.map(t => {
    const idades = porColuna.get(t.id) || [];
    return {
      id: t.id,
      name: t.name,
      position: t.position ?? 0,
      holdsAgent: Boolean(t.manterAgentePausado),
      cards: idades.length,
      paradoMedioDias: idades.length ? dias(idades.reduce((a, b) => a + b, 0) / idades.length) : null,
      maisAntigoDias: idades.length ? dias(Math.max(...idades)) : null,
      entradas: entradas.get(t.id) || 0,
      entradasCards: (cardsQueEntraram.get(t.id) || new Set<number>()).size,
      fechamento: ehFechamento(t),
      saidas: saidas.get(t.id) || 0
    };
  });
  // O mesmo card em duas colunas de fechamento ("Serviço finalizado" → "Fechado") é UM serviço fechado.
  const fechadosNaJanela = new Set<number>();
  for (const t of tags) {
    if (!ehFechamento(t)) continue;
    (cardsQueEntraram.get(t.id) || new Set<number>()).forEach(id => fechadosNaJanela.add(id));
  }
  // Raia "Em aberto": cards abertos sem coluna.
  const semColuna = [...abertosIds].filter(id => !comColuna.has(id)).length;
  columns.unshift({
    id: null,
    name: (funil && funil.defaultLaneName) || NOME_PADRAO_DA_RAIA,
    position: -1,
    holdsAgent: false,
    fechamento: false,
    cards: semColuna,
    paradoMedioDias: null,
    maisAntigoDias: null,
    entradas: 0,
    entradasCards: 0,
    saidas: 0
  });

  // Automações do funil (por coluna ou da raia) + execuções na janela.
  const autos = await KanbanAutomation.findAll({
    where: { companyId, [Op.or]: [{ tagId: { [Op.in]: tagIds.length ? tagIds : [-1] } }, { tagId: null, pipelineId: alvo || null }] },
    order: [["id", "ASC"]]
  });
  const runs = autos.length
    ? await KanbanAutomationRun.findAll({
        where: { companyId, automationId: { [Op.in]: autos.map(a => a.id) }, createdAt: { [Op.gte]: desde } },
        attributes: ["automationId", "status", "createdAt"],
        raw: true
      })
    : [];
  const runsPor = new Map<number, { total: number; sucesso: number; parcial: number; falha: number; last: number }>();
  for (const r of runs) {
    const k = (r as any).automationId as number;
    const acc = runsPor.get(k) || { total: 0, sucesso: 0, parcial: 0, falha: 0, last: 0 };
    acc.total += 1;
    const st = String((r as any).status || "");
    if (st === "sucesso") acc.sucesso += 1;
    else if (st === "parcial") acc.parcial += 1;
    else if (st === "falha") acc.falha += 1;
    acc.last = Math.max(acc.last, new Date((r as any).createdAt).getTime());
    runsPor.set(k, acc);
  }
  const resumoAcao = (a: any): string => {
    if (!a || typeof a !== "object") return "?";
    if (a.type === "template") return `template:${a.templateName || "?"}`;
    if (a.type === "move_column") return `move_column:${nomeDaTag.get(Number(a.targetTagId)) || a.targetTagId || "?"}`;
    return String(a.type || "?");
  };
  const automations: AutomacaoDoFunil[] = autos.map(a => {
    const trig = parseJson(a.triggers);
    const acts = parseJson(a.actions);
    const triggers = Array.isArray(trig) ? trig.map((t: any) => String(t?.type || "?")) : a.trigger ? [String(a.trigger)] : [];
    const actions = Array.isArray(acts) ? acts.map(resumoAcao) : a.action ? [String(a.action)] : [];
    const r = runsPor.get(a.id);
    return {
      id: a.id,
      name: a.name,
      active: Boolean(a.active),
      column: a.tagId ? { id: a.tagId, name: nomeDaTag.get(a.tagId) || "?" } : null,
      triggers,
      actions,
      settings: parseJson(a.settings),
      runs: r ? { total: r.total, sucesso: r.sucesso, parcial: r.parcial, falha: r.falha } : { total: 0, sucesso: 0, parcial: 0, falha: 0 },
      lastRunAt: r && r.last ? new Date(r.last) : null
    };
  });

  // Fechamentos na janela por resultado do motivo.
  const fechamentos = await TicketEvent.findAll({
    where: { companyId, type: "closed", createdAt: { [Op.gte]: desde } },
    attributes: ["ticketId"],
    raw: true
  });
  const fechadosIds = [...new Set(fechamentos.map(f => (f as any).ticketId as number))];
  const fechados = { total: fechadosIds.length, ganho: 0, perda: 0, neutro: 0, semMotivo: 0 };
  if (fechadosIds.length) {
    const tickets = await Ticket.findAll({ where: { id: { [Op.in]: fechadosIds }, companyId }, attributes: ["id", "closeReasonId"], raw: true });
    const motivos = await TicketCloseReason.findAll({ where: { companyId }, attributes: ["id", "outcome"], raw: true });
    const outcome = new Map<number, string>(motivos.map(m => [m.id, String(m.outcome || "neutro")]));
    for (const t of tickets) {
      const o = (t as any).closeReasonId ? outcome.get((t as any).closeReasonId) : null;
      if (!o) fechados.semMotivo += 1;
      else if (o === "ganho") fechados.ganho += 1;
      else if (o === "perda") fechados.perda += 1;
      else fechados.neutro += 1;
    }
  }

  return { pipeline: funil ? { id: funil.id, name: funil.name, closedTagId: funil.closedTagId ?? null } : null, dias: janela, columns, automations, fechados, cardsEmFechamento: fechadosNaJanela.size };
};

export default ListarFunilViaApiService;
