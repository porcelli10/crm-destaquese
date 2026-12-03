import { Op } from "sequelize";
import Setting from "../../models/Setting";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import Ticket from "../../models/Ticket";
import TicketCustomField from "../../models/TicketCustomField";
import TicketEvent from "../../models/TicketEvent";
import ServiceOrder from "../../models/ServiceOrder";
import User from "../../models/User";
import { ehCampoDeAgendamento } from "../../helpers/agendamentoDoCard";
import {
  CHAVE_PRESENCA,
  CHAVE_PRESENCA_MINUTOS,
  CHAVE_PRESENCA_REGRAS,
  ehColunaDeAgendamento,
  lerRegrasDaPresenca,
  horarioDoAgendamento,
  limiteDaPresenca,
  toleranciaEmMinutos
} from "../../helpers/presencaNoAgendamento";

/**
 * Presença no agendamento — a LEITURA (cards em agendamento, presença de
 * cada um). Separada do serviço que move o card porque a listagem do Kanban a
 * usa, e o serviço puxa o `SetTicketStageService` (e com ele `config/auth`,
 * que lança sem JWT_SECRET e derrubaria os testes da listagem).
 */

const MIN = 60 * 1000;
/** O.S. aberta por pessoa a partir deste tanto antes do horário vale presença. */
const OS_ANTES_DO_HORARIO_MIN = 3 * 60;

export interface CardEmAgendamento {
  ticketId: number;
  contactId: number;
  userId: number | null;
  companyId: number;
  tag: Tag;
  /** Coluna de destino escolhida pela empresa; nulo = a regra automática. */
  destinoId: number | null;
  entrouEm: Date;
  textoDoHorario: string | null;
  campoGravadoEm: Date | null;
  horario: Date | null;
}

export interface PresencaRegistrada {
  em: Date;
  por: string | null;
  via: "botao" | "os";
  /** A opção escolhida no popup ("Fechou", "Não fechou"…), se houver. */
  resultado?: string | null;
}

export const lerSetting = async (companyId: number, key: string): Promise<string | null> => {
  const s = await Setting.findOne({ where: { companyId, key }, attributes: ["value"] });
  return s?.value ?? null;
};

export const presencaLigada = async (companyId: number): Promise<boolean> =>
  (await lerSetting(companyId, CHAVE_PRESENCA)) === "enabled";

/** Os cards que estão HOJE numa coluna de agendamento, com o horário lido. */
export const cardsEmAgendamento = async (
  companyId: number,
  ticketIds?: number[],
  agora: Date = new Date()
): Promise<CardEmAgendamento[]> => {
  // Colunas escolhidas pela empresa vencem a regra por nome/papel.
  const regras = lerRegrasDaPresenca(await lerSetting(companyId, CHAVE_PRESENCA_REGRAS));
  const destinoPorOrigem = new Map(regras.map(r => [r.origem, r.destino]));
  const todas = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id", "name", "papel", "pipelineId"]
  });
  const colunas = regras.length
    ? todas.filter(t => destinoPorOrigem.has(t.id))
    : todas.filter(ehColunaDeAgendamento);
  if (!colunas.length) return [];
  if (ticketIds && !ticketIds.length) return [];

  const vinculos = await TicketTag.findAll({
    where: {
      tagId: { [Op.in]: colunas.map(c => c.id) },
      ...(ticketIds ? { ticketId: { [Op.in]: ticketIds } } : {})
    },
    include: [
      {
        model: Ticket,
        as: "ticket",
        required: true,
        attributes: ["id", "contactId", "userId", "companyId"],
        where: { companyId, isGroup: false, importedHistory: false }
      }
    ]
  });
  if (!vinculos.length) return [];

  const ids = vinculos.map(v => v.ticketId);
  const campos = await TicketCustomField.findAll({
    where: { ticketId: { [Op.in]: ids }, name: { [Op.iLike]: "%agendamento%" } },
    attributes: ["ticketId", "name", "value", "updatedAt"]
  });
  const campoPorTicket = new Map<number, TicketCustomField>();
  campos
    .filter(c => ehCampoDeAgendamento(c.name))
    .forEach(c => campoPorTicket.set(c.ticketId, c));

  return vinculos.map(v => {
    const campo = campoPorTicket.get(v.ticketId) || null;
    const texto = campo?.value ? String(campo.value) : null;
    return {
      ticketId: v.ticketId,
      contactId: Number(v.ticket.contactId),
      userId: v.ticket.userId ? Number(v.ticket.userId) : null,
      companyId,
      tag: colunas.find(c => c.id === v.tagId) as Tag,
      destinoId: destinoPorOrigem.get(v.tagId) ?? null,
      entrouEm: v.createdAt,
      textoDoHorario: texto,
      campoGravadoEm: campo?.updatedAt || null,
      horario: horarioDoAgendamento(texto, agora)
    };
  });
};

/** A presença de cada card (botão ou O.S.), em lote. */
export const presencasDosCards = async (
  cards: CardEmAgendamento[]
): Promise<Map<number, PresencaRegistrada>> => {
  const resultado = new Map<number, PresencaRegistrada>();
  if (!cards.length) return resultado;

  const eventos = await TicketEvent.findAll({
    where: {
      ticketId: { [Op.in]: cards.map(c => c.ticketId) },
      type: "attendance_confirmed"
    },
    include: [{ model: User, as: "user", attributes: ["id", "name"] }],
    order: [["createdAt", "DESC"]]
  });

  for (const card of cards) {
    const piso = Math.max(card.entrouEm.getTime(), card.campoGravadoEm?.getTime() ?? 0);
    const ev = eventos.find(e => e.ticketId === card.ticketId && e.createdAt.getTime() >= piso);
    if (ev) {
      resultado.set(card.ticketId, {
        em: ev.createdAt,
        por: (ev as any).user?.name ?? null,
        via: "botao",
        resultado: (ev as any).payload?.resultado ?? null
      });
    }
  }

  // O.S. aberta por pessoa perto do horário.
  const comHorario = cards.filter(c => c.horario && !resultado.has(c.ticketId));
  if (comHorario.length) {
    const ordens = await ServiceOrder.findAll({
      where: {
        companyId: comHorario[0].companyId,
        contactId: { [Op.in]: comHorario.map(c => c.contactId) },
        userId: { [Op.ne]: null }
      },
      attributes: ["id", "contactId", "createdAt"]
    });
    for (const card of comHorario) {
      const piso = Math.max(
        card.entrouEm.getTime(),
        (card.horario as Date).getTime() - OS_ANTES_DO_HORARIO_MIN * MIN
      );
      const os = ordens.find(
        o => Number(o.contactId) === card.contactId && o.createdAt.getTime() >= piso
      );
      if (os) resultado.set(card.ticketId, { em: os.createdAt, por: null, via: "os" });
    }
  }

  return resultado;
};

/**
 * Para o quadro: só os cards em coluna de agendamento, e só com a opção
 * ligada (sem ela o botão não tem para que servir).
 */
export const presencaDosCards = async (
  companyId: number,
  ticketIds: number[]
): Promise<Record<number, any>> => {
  if (!ticketIds.length || !(await presencaLigada(companyId))) return {};
  const tolerancia = toleranciaEmMinutos(await lerSetting(companyId, CHAVE_PRESENCA_MINUTOS));
  const cards = await cardsEmAgendamento(companyId, ticketIds);
  const presencas = await presencasDosCards(cards);
  const mapa: Record<number, any> = {};
  for (const c of cards) {
    const p = presencas.get(c.ticketId) || null;
    mapa[c.ticketId] = {
      horario: c.horario ? c.horario.toISOString() : null,
      limite: c.horario ? limiteDaPresenca(c.horario, tolerancia).toISOString() : null,
      registradaEm: p ? p.em.toISOString() : null,
      registradaPor: p?.por ?? null,
      via: p?.via ?? null,
      resultado: p?.resultado ?? null
    };
  }
  return mapa;
};

