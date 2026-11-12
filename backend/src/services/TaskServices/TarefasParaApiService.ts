import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import Setting from "../../models/Setting";
import Task from "../../models/Task";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";
import {
  lerColunasIgnoradas,
  lerLimiarDeDias
} from "../../helpers/lembreteDoKanban";
import { CardsParadosDoKanbanService } from "../CompanyServices/ColunasParadasDoKanbanService";
import AtualizarTarefaService from "./AtualizarTarefaService";
import CriarTarefaService from "./CriarTarefaService";
import ListarTarefasService from "./ListarTarefasService";
import {
  escolherResponsavel,
  resumirTarefa,
  TarefaParaApi,
  UsuarioResumo
} from "../../helpers/tarefaParaApi";

export { escolherResponsavel, resumirTarefa };

/**
 * Tarefas e cards parados para a API externa (token da CONEXÃO) — quem chama é
 * o assistente do gestor do agente (o dono, pelo WhatsApp): "quais cards
 * preciso atualizar?", "o que tem pendente?", "cria uma tarefa pra Ana ligar
 * pro João amanhã 14h".
 *
 * A empresa sai SEMPRE da conexão (quem chama passa o `companyId` já
 * resolvido); não há parâmetro de empresa, de propósito.
 *
 * Não há usuário logado: o token é da conexão. Quem "cria" a tarefa
 * (`createdBy`) é o ADMIN da empresa — o dono, que é quem está pedindo —, e o
 * responsável é quem ele nomear, ou o mesmo admin.
 */

const DIA = 24 * 60 * 60 * 1000;

// ───────────────────────────── banco ─────────────────────────────

/** O admin da empresa (o mais antigo): o "autor" das tarefas que vêm pela API. */
const adminDaEmpresa = async (companyId: number): Promise<User> => {
  const admin =
    (await User.findOne({
      where: { companyId, profile: "admin", super: false },
      order: [["id", "ASC"]],
      attributes: ["id", "name"]
    })) ||
    (await User.findOne({
      where: { companyId },
      order: [["id", "ASC"]],
      attributes: ["id", "name"]
    }));
  if (!admin) throw new AppError("A empresa não tem nenhum usuário no CRM.", 404);
  return admin;
};

export const listarResponsaveis = async (
  companyId: number
): Promise<UsuarioResumo[]> => {
  const us = await User.findAll({
    where: { companyId },
    attributes: ["id", "name"],
    order: [["name", "ASC"]]
  });
  return us.map(u => ({ id: u.id, name: u.name }));
};

/** O contato do telefone, em qualquer grafia do 9º dígito. Não cria contato. */
const contatoDoTelefone = async (
  companyId: number,
  telefone: string
): Promise<Contact | null> => {
  const numero = String(telefone || "").replace(/\D/g, "");
  if (numero.length < 10) {
    throw new AppError("Informe o telefone do cliente com DDD (ex.: 5511987654321).", 400);
  }
  const variantes = brazilianNumberVariants(numero);
  return Contact.findOne({
    where: { companyId, number: { [Op.in]: variantes.length ? variantes : [numero] } },
    attributes: ["id", "name", "number"],
    order: [["updatedAt", "DESC"]]
  });
};

export const listarTarefasParaApi = async ({
  companyId,
  situacao,
  telefone
}: {
  companyId: number;
  situacao?: string;
  telefone?: string;
}): Promise<{ total: number; tarefas: TarefaParaApi[] }> => {
  const validas = ["pendentes", "vencidas", "hoje", "concluidas", "todas"];
  const s = validas.includes(String(situacao)) ? String(situacao) : "pendentes";
  let contactId: number | undefined;
  if (telefone) {
    const c = await contatoDoTelefone(companyId, telefone);
    if (!c) return { total: 0, tarefas: [] };
    contactId = c.id;
  }
  const r = await ListarTarefasService({
    companyId,
    actorId: 0,
    escopo: "todas",
    situacao: s,
    contactId,
    pageSize: 50
  });
  const agora = new Date();
  return { total: r.count, tarefas: r.tasks.map(t => resumirTarefa(t, agora)) };
};

export const criarTarefaParaApi = async ({
  companyId,
  titulo,
  descricao,
  prazo,
  lembreteMinutos,
  telefone,
  responsavel
}: {
  companyId: number;
  titulo: unknown;
  descricao?: unknown;
  prazo?: unknown;
  lembreteMinutos?: unknown;
  telefone?: string;
  responsavel?: string;
}): Promise<TarefaParaApi> => {
  const admin = await adminDaEmpresa(companyId);

  let userId: number = admin.id;
  if (responsavel && String(responsavel).trim()) {
    const escolha = escolherResponsavel(
      await listarResponsaveis(companyId),
      String(responsavel)
    );
    if (escolha.tipo !== "achou") {
      const nomes = escolha.opcoes.map(o => o.name).join(", ");
      throw new AppError(
        escolha.tipo === "ambiguo"
          ? `Mais de um usuário com esse nome: ${nomes}. Diga qual.`
          : `Não achei usuário "${responsavel}" no CRM. Usuários: ${nomes}.`,
        422
      );
    }
    userId = escolha.usuario.id;
  }

  let contactId: number | undefined;
  if (telefone && String(telefone).replace(/\D/g, "")) {
    const c = await contatoDoTelefone(companyId, telefone);
    if (!c) throw new AppError("Não achei esse telefone nos contatos do CRM.", 404);
    contactId = c.id;
  }

  const criada = await CriarTarefaService({
    companyId,
    actorId: admin.id,
    title: titulo,
    description: descricao,
    dueAt: prazo,
    remindMinutesBefore: lembreteMinutos,
    userId,
    contactId
  });
  return resumirTarefa(criada);
};

export const concluirTarefaParaApi = async ({
  companyId,
  id
}: {
  companyId: number;
  id: unknown;
}): Promise<TarefaParaApi> => {
  if (!id || !Number.isInteger(Number(id))) throw new AppError("id é obrigatório", 400);
  // `companyId` na busca do serviço: id de outra empresa responde 404.
  const t = await AtualizarTarefaService({
    id: Number(id),
    companyId,
    status: "concluida"
  });
  return resumirTarefa(t);
};

export interface CardParadoParaApi {
  ticketId: number;
  coluna: string;
  dias: number;
  nome: string | null;
  telefone: string | null;
  atendente: string | null;
}

/**
 * Os cards parados — a MESMA régua do lembrete do Kanban (limiar de dias e
 * colunas ignoradas da empresa), para o "quais cards preciso atualizar?" do
 * dono bater com o popup que a equipe vê.
 */
export const cardsParadosParaApi = async ({
  companyId,
  limite = 30
}: {
  companyId: number;
  limite?: number;
}): Promise<{
  limiarDias: number;
  total: number;
  porColuna: Array<{ coluna: string; total: number }>;
  cards: CardParadoParaApi[];
}> => {
  const linhas = await Setting.findAll({
    where: {
      companyId,
      key: ["lembreteKanbanDiasParado", "lembreteKanbanColunasIgnoradas"]
    },
    attributes: ["key", "value"]
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;
  const limiarDias = lerLimiarDeDias(valor("lembreteKanbanDiasParado"));
  const agora = Date.now();
  const todos = await CardsParadosDoKanbanService(
    companyId,
    limiarDias,
    agora,
    lerColunasIgnoradas(valor("lembreteKanbanColunasIgnoradas"))
  );

  const contagem = new Map<string, number>();
  for (const c of todos) contagem.set(c.coluna, (contagem.get(c.coluna) || 0) + 1);
  const porColuna = Array.from(contagem, ([coluna, total]) => ({ coluna, total })).sort(
    (a, b) => b.total - a.total
  );

  // Os mais antigos primeiro (a consulta já vem por entrada na coluna).
  const recorte = todos.slice(0, Math.max(1, Math.min(100, Number(limite) || 30)));
  const tickets = recorte.length
    ? await Ticket.findAll({
        where: { id: recorte.map(c => Number(c.ticketId)), companyId },
        attributes: ["id"],
        include: [
          { model: Contact, as: "contact", attributes: ["name", "number"] },
          { model: User, as: "user", attributes: ["name"] }
        ]
      })
    : [];
  const porId = new Map(tickets.map(t => [t.id, t as any]));

  return {
    limiarDias,
    total: todos.length,
    porColuna,
    cards: recorte.map(c => {
      const t = porId.get(Number(c.ticketId));
      return {
        ticketId: Number(c.ticketId),
        coluna: c.coluna,
        dias: Math.max(0, Math.floor((agora - new Date(c.entrouEm).getTime()) / DIA)),
        nome: t?.contact?.name || null,
        telefone: t?.contact?.number || null,
        atendente: t?.user?.name || null
      };
    })
  };
};
