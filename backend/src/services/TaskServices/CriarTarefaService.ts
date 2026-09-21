import Task from "../../models/Task";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { normalizarTarefa } from "../../helpers/tarefa";
import { carregarTarefa, emitirTarefa } from "./comum";

interface Request {
  companyId: number;
  /** Quem está criando — vira `createdBy` e o responsável padrão. */
  actorId: number;
  title: unknown;
  description?: unknown;
  dueAt?: unknown;
  remindMinutesBefore?: unknown;
  /** O responsável. Ausente = quem criou. `null` explícito = ninguém. */
  userId?: number | string | null;
  ticketId?: number | string | null;
}

/**
 * Cria uma tarefa — da aba Tarefas, do ⋮ da conversa ou do detalhe do card.
 *
 * - **O atendimento é procurado NA EMPRESA do token, e o contato vem dele**,
 *   nunca do corpo: um `ticketId` de outro cliente do CRM penduraria a
 *   tarefa (com o nome do contato dele) na lista desta empresa. Mesma régua
 *   do `POST /ticket-notes`.
 * - **O responsável também é conferido contra a empresa.** Um id solto
 *   mandaria o aviso — com o nome do cliente — para a tela de outro
 *   assinante. É a régua do `AvisarNoPainelService`.
 * - **Sem responsável, é de quem criou.** Tarefa sem dono não apita para
 *   ninguém, e a pessoa que marcou "ligar amanhã" espera ser lembrada.
 */
const CriarTarefaService = async ({
  companyId,
  actorId,
  title,
  description,
  dueAt,
  remindMinutesBefore,
  userId,
  ticketId
}: Request): Promise<Task> => {
  const normalizada = normalizarTarefa({
    title,
    description,
    dueAt,
    remindMinutesBefore
  });
  if (normalizada.ok === false) {
    throw new AppError(normalizada.erros.join(" "), 400);
  }

  let ticket: Ticket | null = null;
  if (ticketId) {
    ticket = await Ticket.findOne({
      where: { id: Number(ticketId), companyId },
      attributes: ["id", "contactId"]
    });
    if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  let responsavel: number | null = actorId;
  if (userId === null) {
    responsavel = null;
  } else if (userId !== undefined && userId !== "") {
    const u = await User.findOne({
      where: { id: Number(userId), companyId },
      attributes: ["id"]
    });
    if (!u) throw new AppError("ERR_NO_USER_FOUND", 404);
    responsavel = u.id;
  }

  const criada = await Task.create({
    companyId,
    ...normalizada.tarefa,
    status: "pendente",
    userId: responsavel,
    createdBy: actorId,
    ticketId: ticket ? ticket.id : null,
    contactId: ticket ? ticket.contactId : null
  } as any);

  const completa = (await carregarTarefa(criada.id)) || criada;
  emitirTarefa(companyId, "create", completa);
  return completa;
};

export default CriarTarefaService;
