import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import ContactSummary from "../../models/ContactSummary";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import resumoDeContatoNoCorpo from "../../helpers/previaDeContatoCompartilhado";
import {
  LinhaDaConversa,
  MAX_MENSAGENS_POR_RESUMO,
  ModoDoResumo,
  montarPedido,
  montarTranscricao,
  textoDaMensagem
} from "../../helpers/resumoDaConversa";
import { autorDaMensagem } from "../TicketServices/GerarPdfDaConversaService";
import { gerarResumoPeloAgente, resumoDisponivel } from "./agenteResumo";

/**
 * Resumo da conversa por IA, com histórico (uma linha por resumo).
 *
 * - novo:      lê a conversa (até as 600 mais recentes) e grava um resumo.
 * - atualizar: parte do último resumo e lê SÓ as mensagens depois dele.
 * - regravar:  refaz do zero o texto de um resumo que já existe, sobre o
 *              mesmo período que ele cobria, e SUBSTITUI esse texto.
 *
 * A conversa é a do CONTATO na empresa (todos os atendimentos dele), porque é
 * isso que a gaveta "Dados do contato" descreve.
 */

const emAndamento = new Set<string>();

const ATRIBUTOS_DO_RESUMO = [
  "id",
  "contactId",
  "ticketId",
  "summary",
  "kind",
  "messageCount",
  "messagesFrom",
  "messagesUntil",
  "model",
  "userId",
  "createdAt",
  "updatedAt"
];

const carregarContato = async (contactId: number, companyId: number): Promise<Contact> => {
  const contato = await Contact.findOne({
    where: { id: contactId, companyId },
    attributes: ["id", "name", "number"]
  });
  if (!contato) throw new AppError("Contato não encontrado.", 404);
  return contato;
};

const carregarResumo = async (id: number, companyId: number): Promise<ContactSummary> => {
  const resumo = await ContactSummary.findOne({ where: { id, companyId } });
  if (!resumo) throw new AppError("Resumo não encontrado.", 404);
  return resumo;
};

/**
 * As mensagens do contato no intervalo, as mais RECENTES primeiro na busca e
 * devolvidas em ordem cronológica. `total` conta tudo no intervalo, para quem
 * chama saber quantas ficaram de fora.
 */
/** Conexão do atendimento (para achar o agente certo quando a empresa tem dois). */
const conexaoDoContato = async (
  contactId: number,
  companyId: number,
  ticketId?: number | null
): Promise<number | null> => {
  const ticket = await Ticket.findOne({
    where: ticketId ? { id: ticketId, contactId, companyId } : { contactId, companyId },
    attributes: ["id", "whatsappId"],
    order: [["updatedAt", "DESC"]]
  });
  return ticket?.whatsappId || null;
};

const lerConversa = async (args: {
  contactId: number;
  companyId: number;
  depoisDe?: Date | null;
  ate?: Date | null;
}) => {
  const tickets = await Ticket.findAll({
    where: { contactId: args.contactId, companyId: args.companyId },
    attributes: ["id"]
  });
  const ticketIds = tickets.map(t => t.id);
  if (!ticketIds.length) return { mensagens: [] as Message[], total: 0 };

  const createdAt: any = {};
  if (args.depoisDe) createdAt[Op.gt] = args.depoisDe;
  if (args.ate) createdAt[Op.lte] = args.ate;

  const where: any = { companyId: args.companyId, ticketId: { [Op.in]: ticketIds } };
  if (Object.getOwnPropertySymbols(createdAt).length) where.createdAt = createdAt;

  const [total, recentes] = await Promise.all([
    Message.count({ where }),
    Message.findAll({
      where,
      attributes: ["id", "body", "fromMe", "mediaType", "transcription", "isDeleted", "origin", "createdAt"],
      include: [{ model: User, as: "user", attributes: ["id", "name"], required: false }],
      order: [["createdAt", "DESC"]],
      limit: MAX_MENSAGENS_POR_RESUMO
    })
  ]);

  return { mensagens: recentes.reverse(), total };
};

const paraLinhas = (mensagens: Message[], nomeDoContato: string): LinhaDaConversa[] =>
  mensagens
    .map(m => {
      const contatoCompartilhado = resumoDeContatoNoCorpo(m.body);
      const texto = contatoCompartilhado
        ? `[contato compartilhado] ${contatoCompartilhado}`
        : textoDaMensagem(m);
      return {
        quando: m.createdAt,
        autor: autorDaMensagem(m, nomeDoContato || "Cliente").nome,
        texto
      };
    })
    .filter(l => l.texto);

const serializar = (r: ContactSummary) => ({
  ...r.get({ plain: true }),
  user: r.user ? { id: r.user.id, name: r.user.name } : null
});

export const listarResumos = async (contactId: number, companyId: number) => {
  await carregarContato(contactId, companyId);
  const resumos = await ContactSummary.findAll({
    where: { contactId, companyId },
    attributes: ATRIBUTOS_DO_RESUMO,
    include: [{ model: User, as: "user", attributes: ["id", "name"], required: false }],
    order: [["createdAt", "DESC"]],
    limit: 50
  });
  return {
    disponivel: await resumoDisponivel(companyId),
    resumos: resumos.map(serializar)
  };
};

const comTrava = async <T>(chave: string, fn: () => Promise<T>): Promise<T> => {
  if (emAndamento.has(chave)) {
    throw new AppError("Já há um resumo sendo gerado para este contato. Aguarde.", 409);
  }
  emAndamento.add(chave);
  try {
    return await fn();
  } finally {
    emAndamento.delete(chave);
  }
};

/** "Gerar" e "Atualizar": sempre acrescenta uma linha ao histórico. */
export const gerarResumo = async (args: {
  contactId: number;
  companyId: number;
  userId: number;
  modo: "novo" | "atualizar";
  ticketId?: number | null;
}) => {
  const contato = await carregarContato(args.contactId, args.companyId);

  let ticketId: number | null = null;
  if (args.ticketId) {
    const ticket = await Ticket.findOne({
      where: { id: args.ticketId, companyId: args.companyId, contactId: contato.id },
      attributes: ["id"]
    });
    ticketId = ticket ? ticket.id : null;
  }

  return comTrava(`${args.companyId}:${contato.id}`, async () => {
    const anterior =
      args.modo === "atualizar"
        ? await ContactSummary.findOne({
            where: { contactId: contato.id, companyId: args.companyId },
            order: [["createdAt", "DESC"]]
          })
        : null;

    // sem resumo anterior, "atualizar" é o mesmo que gerar do zero
    const modo: ModoDoResumo = anterior ? "atualizar" : "novo";

    const { mensagens, total } = await lerConversa({
      contactId: contato.id,
      companyId: args.companyId,
      depoisDe: anterior?.messagesUntil || null
    });

    const linhas = paraLinhas(mensagens, contato.name);
    if (!linhas.length) {
      throw new AppError(
        anterior
          ? "Não chegou nenhuma mensagem nova desde o último resumo."
          : "Este contato ainda não tem mensagens para resumir.",
        400
      );
    }

    const pedido = montarPedido({
      modo,
      nomeDoContato: contato.name,
      transcricao: montarTranscricao(linhas),
      resumoAnterior: anterior?.summary,
      cortadas: Math.max(0, total - mensagens.length)
    });

    const { texto, modelo } = await gerarResumoPeloAgente({
      companyId: args.companyId,
      whatsappId: await conexaoDoContato(contato.id, args.companyId, ticketId),
      pedido
    });

    const criado = await ContactSummary.create({
      companyId: args.companyId,
      contactId: contato.id,
      ticketId,
      summary: texto,
      kind: modo === "atualizar" ? "atualizado" : "gerado",
      messageCount: (modo === "atualizar" ? anterior.messageCount || 0 : 0) + mensagens.length,
      messagesFrom: modo === "atualizar" ? anterior.messagesFrom : mensagens[0].createdAt,
      messagesUntil: mensagens[mensagens.length - 1].createdAt,
      model: modelo,
      userId: args.userId
    } as any);

    await criado.reload({
      include: [{ model: User, as: "user", attributes: ["id", "name"], required: false }]
    });
    return { resumo: serializar(criado), cortadas: Math.max(0, total - mensagens.length) };
  });
};

/**
 * "Regravar": refaz do zero sobre o mesmo período do resumo escolhido
 * (até o `messagesUntil` dele) e substitui o texto. O resto do histórico fica.
 */
export const regravarResumo = async (args: { id: number; companyId: number; userId: number }) => {
  const resumo = await carregarResumo(args.id, args.companyId);
  const contato = await carregarContato(resumo.contactId, args.companyId);

  return comTrava(`${args.companyId}:${contato.id}`, async () => {
    const { mensagens, total } = await lerConversa({
      contactId: contato.id,
      companyId: args.companyId,
      ate: resumo.messagesUntil || null
    });

    const linhas = paraLinhas(mensagens, contato.name);
    if (!linhas.length) {
      throw new AppError("As mensagens que este resumo cobria não existem mais.", 400);
    }

    const { texto, modelo } = await gerarResumoPeloAgente({
      companyId: args.companyId,
      whatsappId: await conexaoDoContato(contato.id, args.companyId, resumo.ticketId),
      pedido: montarPedido({
        modo: "regravar",
        nomeDoContato: contato.name,
        transcricao: montarTranscricao(linhas),
        cortadas: Math.max(0, total - mensagens.length)
      })
    });

    await resumo.update({
      summary: texto,
      kind: "regravado",
      model: modelo,
      messageCount: mensagens.length,
      messagesFrom: mensagens[0].createdAt,
      messagesUntil: mensagens[mensagens.length - 1].createdAt,
      userId: args.userId
    });
    await resumo.reload({
      include: [{ model: User, as: "user", attributes: ["id", "name"], required: false }]
    });
    return { resumo: serializar(resumo), cortadas: Math.max(0, total - mensagens.length) };
  });
};

/** Correção à mão do texto. Não chama a IA. */
export const editarResumo = async (args: {
  id: number;
  companyId: number;
  userId: number;
  summary: string;
}) => {
  const texto = String(args.summary || "").trim();
  if (!texto) throw new AppError("O resumo não pode ficar vazio.", 400);
  if (texto.length > 20000) throw new AppError("O resumo passou de 20 mil caracteres.", 400);

  const resumo = await carregarResumo(args.id, args.companyId);
  await resumo.update({ summary: texto, kind: "editado", userId: args.userId });
  await resumo.reload({
    include: [{ model: User, as: "user", attributes: ["id", "name"], required: false }]
  });
  return serializar(resumo);
};

/** Apagar: quem gerou/editou por último, ou admin. */
export const apagarResumo = async (args: {
  id: number;
  companyId: number;
  userId: number;
  profile: string;
}) => {
  const resumo = await carregarResumo(args.id, args.companyId);
  if (args.profile !== "admin" && resumo.userId !== args.userId) {
    throw new AppError("Só quem gerou o resumo ou um administrador pode apagá-lo.", 403);
  }
  await resumo.destroy();
};
