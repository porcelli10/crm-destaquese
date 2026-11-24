import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import Pipeline from "../../models/Pipeline";
import TicketCloseReason from "../../models/TicketCloseReason";
import TicketEvent from "../../models/TicketEvent";
import TicketCustomField from "../../models/TicketCustomField";
import LocalizarCardViaApiService from "./LocalizarCardViaApiService";
import { pipelineDoTicket } from "../PipelineServices/ResolverPipelineService";
import { ResultadoDoMotivo } from "../../helpers/resultadoDoMotivo";

interface Request {
  whatsappId: number;
  number?: string;
  ticketId?: number;
}

export interface Lead {
  id: number;
  column: string | null;
  number: string;
  name: string;
  // --- campos acrescentados em 2026-10-07 (lead enriquecido) ---
  /** id da coluna (tag kanban), ou null na raia "Em aberto" */
  columnId: number | null;
  /** quando o card ENTROU na coluna atual (TicketTags.createdAt) */
  enteredColumnAt: Date | null;
  pipeline: { id: number; name: string } | null;
  /** open | pending | closed */
  status: string;
  /** valor do negócio (Tickets.value) */
  value: number | null;
  /** motivo de finalização, com o resultado (ganho | perda | neutro) */
  closeReason: { name: string; outcome: ResultadoDoMotivo } | null;
  /** quando o atendimento foi finalizado (último evento "closed") */
  closedAt: Date | null;
  /**
   * Etiquetas comuns (kanban 0) do atendimento, na ordem em que entraram
   * (2026-11-18). O agente de IA as lê como CONTEXTO do caso — "FLUXO |
   * Aprov. Enviado" diz em que pé o atendimento está, inclusive o que a equipe
   * marcou à mão. Colunas (kanban 1) ficam de fora: já saem em `column`.
   */
  tags: string[];
  /**
   * Campos personalizados do card com valor ({ "Resumo da conversa": "…" }) — 2026-11-24, o agente de IA lê antes
   * de ligar pro lead para saber o que já foi tratado.
   */
  fields: Record<string, string>;
}

/**
 * Retorna as informações do lead (card). Usado pela API externa (token da
 * conexão). O lead é localizado pelo ticketId ou pelo número.
 *
 * ## Por que o lead ficou "gordo" (2026-10-07)
 *
 * O CRM antigo (DKW) devolvia o negócio com etapa, valor, ganho/perda com
 * motivo e data da última movimentação em UMA leitura — e era isso que
 * permitia relatório de conversão e follow-up por tempo parado. Tudo isso já
 * existia AQUI no banco (`Tickets.value`, `closeReasonId` + `outcome`,
 * `TicketTags.createdAt`, evento `closed`), só não saía pela API. Os quatro
 * campos originais (`id`, `column`, `number`, `name`) continuam iguais: quem
 * já lê a rota não vê diferença.
 */
const GetKanbanLeadService = async ({
  whatsappId,
  number,
  ticketId
}: Request): Promise<Lead> => {
  const { companyId, ticket, contact } = await LocalizarCardViaApiService({
    whatsappId,
    number,
    ticketId
  });

  // Coluna do pipeline: tag kanban (kanban=1) associada ao ticket. Quando há
  // mais de uma (não deveria), fica a tag de id maior — a mesma régua de antes.
  const ticketTags = await TicketTag.findAll({
    where: { ticketId: ticket.id }
  });
  const tagIds = ticketTags.map(tt => tt.tagId);

  let columnTag: Tag | null = null;
  if (tagIds.length) {
    columnTag = await Tag.findOne({
      where: { id: { [Op.in]: tagIds }, companyId, kanban: 1 },
      order: [["id", "DESC"]]
    });
  }
  const vinculo = columnTag
    ? ticketTags.find(tt => tt.tagId === columnTag!.id) || null
    : null;

  // Funil: o do card, senão o padrão da empresa (régua de `pipelineDoTicket`).
  const pipelineId = await pipelineDoTicket(companyId, ticket.pipelineId);
  const funil = pipelineId
    ? await Pipeline.findOne({
        where: { id: pipelineId, companyId },
        attributes: ["id", "name"]
      })
    : null;

  // Motivo de finalização: o vínculo traz o resultado (ganho/perda/neutro);
  // o nome copiado no fechamento (`ticket.closeReason`) cobre regra apagada.
  let closeReason: Lead["closeReason"] = null;
  if (ticket.closeReasonId) {
    const regra = await TicketCloseReason.findOne({
      where: { id: ticket.closeReasonId, companyId },
      attributes: ["name", "outcome"]
    });
    closeReason = {
      name: regra?.name || ticket.closeReason || "",
      outcome: (regra?.outcome as ResultadoDoMotivo) || "neutro"
    };
  } else if (ticket.closeReason) {
    closeReason = { name: ticket.closeReason, outcome: "neutro" };
  }

  let closedAt: Date | null = null;
  if (ticket.status === "closed") {
    const fechamento = await TicketEvent.findOne({
      where: { ticketId: ticket.id, companyId, type: "closed" },
      order: [["id", "DESC"]],
      attributes: ["createdAt"]
    });
    closedAt = fechamento?.createdAt || ticket.updatedAt || null;
  }

  // Etiquetas comuns na ordem em que entraram no atendimento.
  const comuns = tagIds.length
    ? await Tag.findAll({
        where: { id: { [Op.in]: tagIds }, companyId, kanban: 0 },
        attributes: ["id", "name"],
        raw: true
      })
    : [];
  const nomePorId = new Map(comuns.map(t => [Number(t.id), String(t.name)]));
  const tags = [...ticketTags]
    .sort((a, b) => new Date(a.createdAt as any).getTime() - new Date(b.createdAt as any).getTime())
    .map(tt => nomePorId.get(Number(tt.tagId)))
    .filter((n): n is string => !!n);

  // Campos personalizados do card ("Resumo da conversa", "Data de agendamento", "Modelo"…): o agente de IA lê
  // antes de LIGAR pro lead, pra saber o que já foi tratado (2026-11-24). Vazio não vai.
  const camposDoCard = await TicketCustomField.findAll({
    where: { ticketId: ticket.id, companyId },
    attributes: ["name", "value"],
    order: [["id", "ASC"]],
    raw: true
  });
  const fields: Record<string, string> = {};
  for (const c of camposDoCard as any[]) {
    const valor = String(c.value ?? "").trim();
    if (c.name && valor) fields[String(c.name)] = valor;
  }

  const valorBruto = (ticket as any).value;
  const value =
    valorBruto === null || valorBruto === undefined || valorBruto === ""
      ? null
      : Number(valorBruto);

  return {
    id: ticket.id,
    column: columnTag ? columnTag.name : null,
    number: contact.number,
    name: contact.name,
    columnId: columnTag ? columnTag.id : null,
    enteredColumnAt: vinculo?.createdAt || null,
    pipeline: funil ? { id: funil.id, name: funil.name } : null,
    status: ticket.status,
    value: Number.isFinite(value as number) ? (value as number) : null,
    closeReason,
    closedAt,
    tags,
    fields
  };
};

export default GetKanbanLeadService;
