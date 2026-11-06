import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import Contact from "../../models/Contact";
import Tag from "../../models/Tag";
import Task from "../../models/Task";
import Ticket from "../../models/Ticket";
import TicketNote from "../../models/TicketNote";
import TicketTag from "../../models/TicketTag";
import User from "../../models/User";
import ShowFichaService from "../ContactAgentFieldServices/ShowFichaService";
import OsEmAndamentoPorContatoService from "../ServiceOrderServices/OsEmAndamentoPorContatoService";

/*
 * Tudo o que a extensão do WhatsApp Web mostra sobre a conversa aberta, numa
 * ida só (2026-11-05).
 *
 * A extensão descobre o TELEFONE da conversa (ou a pessoa escolhe o contato
 * na busca, e aí vem o `contactId`) e o painel lateral precisa de: o contato,
 * o card do Kanban, a ficha, as notas, as tarefas e as O.S. em andamento. Uma
 * rota por pedaço seriam seis idas a cada troca de conversa, a ~125 ms cada
 * (a VPS fica em Boston).
 *
 * Só LEITURA. Quem escreve são as rotas que o painel já usa (coluna, valor,
 * ficha, nota, tarefa, etiqueta) — a extensão não tem caminho próprio de
 * escrita, e por isso não diverge do painel em nada que importe.
 *
 * O atendimento escolhido é o mais recente EM ANDAMENTO (open/pending); sem
 * nenhum, o mais recente de qualquer situação. É a mesma régua do
 * `LocalizarCardViaApiService` da API externa.
 */

export const LIMITE_NOTAS = 5;
export const LIMITE_TAREFAS = 5;

interface Pedido {
  companyId: number;
  telefone?: string;
  contactId?: number;
}

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

const ContatoDaConversaService = async ({
  companyId,
  telefone,
  contactId
}: Pedido) => {
  let contato: Contact | null = null;

  if (contactId) {
    contato = await Contact.findOne({
      where: { id: contactId, companyId, isGroup: false }
    });
  } else {
    const numero = digitos(telefone);
    if (numero.length < 8) {
      throw new AppError("Informe o telefone da conversa", 400);
    }
    contato = await FindContactByNumber(numero, companyId);
  }

  if (!contato) {
    return { encontrado: false as const, telefone: digitos(telefone) || null };
  }

  const ticket =
    (await Ticket.findOne({
      where: {
        contactId: contato.id,
        companyId,
        status: { [Op.in]: ["open", "pending"] }
      },
      order: [["updatedAt", "DESC"]]
    })) ||
    (await Ticket.findOne({
      where: { contactId: contato.id, companyId },
      order: [["updatedAt", "DESC"]]
    }));

  let coluna = null;
  let etiquetas: Array<{ id: number; name: string; color: string }> = [];
  let dono: string | null = null;

  if (ticket) {
    const vinculos = await TicketTag.findAll({
      where: { ticketId: ticket.id },
      attributes: ["tagId"]
    });
    const ids = vinculos.map(v => v.tagId);
    const tags = ids.length
      ? await Tag.findAll({
          where: { id: { [Op.in]: ids }, companyId },
          attributes: ["id", "name", "color", "kanban", "pipelineId"]
        })
      : [];
    const deColuna = tags.find(t => Number(t.kanban) === 1);
    coluna = deColuna
      ? { id: deColuna.id, name: deColuna.name, color: deColuna.color }
      : null;
    etiquetas = tags
      .filter(t => Number(t.kanban) !== 1)
      .map(t => ({ id: t.id, name: t.name, color: t.color }));

    if (ticket.userId) {
      const usuario = await User.findOne({
        where: { id: ticket.userId, companyId },
        attributes: ["name"]
      });
      dono = usuario?.name || null;
    }
  }

  const [ficha, notas, tarefas, ordens] = await Promise.all([
    ShowFichaService(contato.id, companyId),
    TicketNote.findAll({
      where: { contactId: contato.id },
      include: [
        {
          model: Ticket,
          as: "ticket",
          where: { companyId },
          attributes: [],
          required: true
        },
        { model: User, as: "user", attributes: ["id", "name"], required: false }
      ],
      order: [["createdAt", "DESC"]],
      limit: LIMITE_NOTAS
    }),
    Task.findAll({
      where: { companyId, contactId: contato.id, status: "pendente" },
      attributes: ["id", "title", "dueAt", "userId"],
      order: [["dueAt", "ASC NULLS LAST"]],
      limit: LIMITE_TAREFAS
    }),
    OsEmAndamentoPorContatoService(companyId, [contato.id])
  ]);

  return {
    encontrado: true as const,
    contato: {
      id: contato.id,
      name: contato.name,
      number: contato.number,
      email: contato.email || null
    },
    atendimento: ticket
      ? {
          id: ticket.id,
          uuid: ticket.uuid,
          status: ticket.status,
          value: ticket.value === null || ticket.value === undefined ? null : Number(ticket.value),
          pipelineId: ticket.pipelineId || null,
          dono,
          coluna,
          etiquetas
        }
      : null,
    ficha,
    notas: notas.map((n: any) => ({
      id: n.id,
      note: n.note,
      createdAt: n.createdAt,
      autor: n.user?.name || null
    })),
    tarefas: tarefas.map(t => ({ id: t.id, title: t.title, dueAt: t.dueAt })),
    os: ordens.get(contato.id) || null
  };
};

export default ContatoDaConversaService;
