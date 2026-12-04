import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import ManterUmaEtiquetaPorGrupo from "../TagServices/ManterUmaEtiquetaPorGrupoService";
import EmitTicketUpdate from "./EmitTicketUpdate";
import { reagirAEtiquetasDoAtendimento } from "./EtiquetaQuePausaAgenteService";

/**
 * Leitura e etiquetas de um funil INTEIRO pela API externa (token da conexão).
 *
 * ## Por quê (2026-10-21)
 *
 * A carteira da Destaque-se (funis "Clientes ativos" e "Clientes inativos")
 * passou a ser sincronizada todo dia com o Asaas por um robô (Rafael). As rotas
 * que já existiam enxergam UM card por vez, achado pelo número — e o
 * `/api/tags/add` escolhe o atendimento aberto mais recente do contato, que
 * pode não ser o card do funil. Para sincronizar é preciso (1) ver o funil
 * todo de uma vez, com coluna, valor e etiquetas, e (2) etiquetar O card, pelo
 * `ticketId`. Só etiqueta comum (kanban = 0): coluna continua sendo trocada
 * pelo `/api/kanban/card` ou `/api/kanban/move`, que carimbam a linha do tempo.
 */

const empresaDaConexao = async (whatsappId: number): Promise<number> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  return whatsapp.companyId;
};

export interface CardDoFunil {
  ticketId: number;
  number: string;
  name: string;
  value: number | null;
  status: string;
  column: { id: number; name: string } | null;
  /** etiquetas comuns (não colunas) */
  tags: string[];
  /** quando o card (atendimento) nasceu: a data de ENTRADA do lead no funil (2026-12-04, previsão do painel de gestão) */
  createdAt: Date;
  updatedAt: Date;
}

/** GET /api/kanban/cards?pipelineId=… → todos os cards do funil. */
export const ListarCardsDoFunilViaApi = async ({
  whatsappId,
  pipelineId
}: {
  whatsappId: number;
  pipelineId: number;
}): Promise<{ pipeline: { id: number; name: string }; cards: CardDoFunil[] }> => {
  const companyId = await empresaDaConexao(whatsappId);
  const funil = await Pipeline.findOne({
    where: { id: pipelineId, companyId },
    attributes: ["id", "name"]
  });
  if (!funil) {
    throw new AppError("Funil não encontrado", 404);
  }

  const tickets = await Ticket.findAll({
    where: { companyId, pipelineId: funil.id },
    attributes: ["id", "value", "status", "createdAt", "updatedAt"],
    include: [
      { model: Contact, as: "contact", attributes: ["number", "name"] },
      { model: Tag, as: "tags", attributes: ["id", "name", "kanban"], through: { attributes: [] } }
    ],
    order: [["id", "ASC"]]
  });

  const cards = tickets.map(t => {
    const tags = ((t as any).tags || []) as Tag[];
    // mais de uma coluna não deveria existir; fica a de id maior (régua do lead)
    const coluna = tags
      .filter(tg => Number(tg.kanban) === 1)
      .sort((a, b) => b.id - a.id)[0];
    const bruto = (t as any).value;
    const valor = bruto === null || bruto === undefined || bruto === "" ? null : Number(bruto);
    const contato = (t as any).contact as Contact | null;
    return {
      ticketId: t.id,
      number: contato?.number || "",
      name: contato?.name || "",
      value: Number.isFinite(valor as number) ? (valor as number) : null,
      status: t.status,
      column: coluna ? { id: coluna.id, name: coluna.name } : null,
      tags: tags.filter(tg => Number(tg.kanban) !== 1).map(tg => tg.name),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt
    };
  });

  return { pipeline: { id: funil.id, name: funil.name }, cards };
};

/**
 * POST /api/kanban/card/update { ticketId, value?, add?: string[], remove?: string[], colors?: {nome: cor} }
 * Etiqueta comum que não existe é criada (cor de `colors`, senão a padrão).
 * O valor vai com `silent` e SEM o `SetKanbanValueService` (que move o card
 * para a coluna de fechamento quando o valor sai de zero) — a mesma escolha do
 * `CriarCardNoKanbanService`: aqui é mensalidade de cliente, não negócio ganho.
 */
export const DefinirEtiquetasDoCardViaApi = async ({
  whatsappId,
  ticketId,
  value,
  add = [],
  remove = [],
  colors = {}
}: {
  whatsappId: number;
  ticketId: number;
  value?: number | string | null;
  add?: string[];
  remove?: string[];
  colors?: Record<string, string>;
}): Promise<{ ticketId: number; value?: number | null; added: string[]; removed: string[] }> => {
  const companyId = await empresaDaConexao(whatsappId);
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  if (!ticket) {
    throw new AppError("Card não encontrado", 404);
  }

  const limpar = (l: unknown): string[] =>
    Array.isArray(l) ? [...new Set(l.map(x => String(x || "").trim()).filter(Boolean))] : [];
  const paraPor = limpar(add);
  const paraTirar = limpar(remove).filter(n => !paraPor.includes(n));
  const mudaValor = value !== undefined;
  let valor: number | null = null;
  if (mudaValor && value !== null && value !== "") {
    valor = Number(value);
    if (!Number.isFinite(valor) || valor < 0) {
      throw new AppError("value inválido", 400);
    }
  }
  if (!paraPor.length && !paraTirar.length && !mudaValor) {
    throw new AppError("Informe value, add e/ou remove", 400);
  }
  if (mudaValor) {
    await ticket.update({ value: valor } as any, { silent: true } as any);
  }

  const existentes = !paraPor.length && !paraTirar.length ? [] : await Tag.findAll({
    where: { companyId, name: { [Op.in]: [...paraPor, ...paraTirar] } }
  });
  const colunaPorEngano = existentes.find(tg => Number(tg.kanban) === 1);
  if (colunaPorEngano) {
    throw new AppError(
      `"${colunaPorEngano.name}" é coluna do funil, não etiqueta — use /api/kanban/move`,
      400
    );
  }

  const adicionadas: Tag[] = [];
  for (const nome of paraPor) {
    let tag = existentes.find(tg => tg.name === nome);
    if (!tag) {
      tag = await Tag.create({ name: nome, color: colors[nome] || "#5C59A0", companyId, kanban: 0 } as any);
    }
    const [, criado] = await TicketTag.findOrCreate({
      where: { ticketId: ticket.id, tagId: tag.id },
      defaults: { ticketId: ticket.id, tagId: tag.id } as any
    });
    if (criado) adicionadas.push(tag);
  }

  const removidas: Tag[] = [];
  for (const nome of paraTirar) {
    const tag = existentes.find(tg => tg.name === nome);
    if (!tag) continue;
    const apagadas = await TicketTag.destroy({ where: { ticketId: ticket.id, tagId: tag.id } });
    if (apagadas > 0) removidas.push(tag);
  }

  // Uma etiqueta por grupo (Setting gruposDeEtiquetaExclusivos). Nunca lança.
  const tiradasPeloGrupo = await ManterUmaEtiquetaPorGrupo({
    ticketId: ticket.id,
    companyId,
    adicionadas: adicionadas.map(t => Number(t.id))
  });

  if (adicionadas.length || removidas.length || tiradasPeloGrupo.length || mudaValor) {
    await EmitTicketUpdate(ticket.id, companyId);
    if (adicionadas.length || removidas.length || tiradasPeloGrupo.length) reagirAEtiquetasDoAtendimento({
      ticketId: ticket.id,
      companyId,
      adicionadas: adicionadas.map(t => t.id),
      removidas: [...removidas.map(t => t.id), ...tiradasPeloGrupo]
    });
  }

  return {
    ticketId: ticket.id,
    ...(mudaValor ? { value: valor } : {}),
    added: adicionadas.map(t => t.name),
    removed: removidas.map(t => t.name)
  };
};
