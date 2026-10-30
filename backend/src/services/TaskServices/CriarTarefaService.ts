import Task from "../../models/Task";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { instanteDoAviso, normalizarTarefa } from "../../helpers/tarefa";
import { primeiraOcorrencia } from "../../helpers/recorrenciaDaTarefa";
import { carregarTarefa, emitirTarefa } from "./comum";
import { resolverVinculo } from "./vinculoDaTarefa";

interface Request {
  companyId: number;
  /** Quem está criando — vira `createdBy` e o responsável padrão. */
  actorId: number;
  title: unknown;
  description?: unknown;
  dueAt?: unknown;
  remindMinutesBefore?: unknown;
  /** Repetição (`helpers/recorrenciaDaTarefa`). Ausente/nulo = tarefa única. */
  recurrence?: unknown;
  /** O responsável. Ausente = quem criou. `null` explícito = ninguém. */
  userId?: number | string | null;
  ticketId?: number | string | null;
  /** O cliente, quando a tarefa nasce na aba Tarefas — o atendimento é o mais recente dele. */
  contactId?: number | string | null;
}

/**
 * Cria uma tarefa — da aba Tarefas, do ⋮ da conversa ou do detalhe do card.
 *
 * - **O vínculo é resolvido por `resolverVinculo`**: o atendimento é procurado
 *   NA EMPRESA do token e o contato vem dele, nunca do corpo — um `ticketId`
 *   de outro cliente do CRM penduraria a tarefa (com o nome do contato dele)
 *   na lista desta empresa. Pela aba Tarefas chega o `contactId`, e o
 *   atendimento é o mais recente do cliente.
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
  recurrence,
  userId,
  ticketId,
  contactId
}: Request): Promise<Task> => {
  const normalizada = normalizarTarefa({
    title,
    description,
    dueAt,
    remindMinutesBefore,
    recurrence
  });
  if (normalizada.ok === false) {
    throw new AppError(normalizada.erros.join(" "), 400);
  }
  const dados = normalizada.tarefa;
  if (dados.recurrence && dados.dueAt) {
    // A primeira ocorrência que ainda não passou — e que cai num dia da regra.
    dados.dueAt = primeiraOcorrencia(dados.recurrence, dados.dueAt);
    dados.notifyAt = instanteDoAviso(dados.dueAt, dados.remindMinutesBefore);
  }

  const vinculo = (await resolverVinculo(companyId, ticketId, contactId)) || {
    ticketId: null,
    contactId: null
  };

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
    ...dados,
    status: "pendente",
    userId: responsavel,
    createdBy: actorId,
    ticketId: vinculo.ticketId,
    contactId: vinculo.contactId
  } as any);

  const completa = (await carregarTarefa(criada.id)) || criada;
  emitirTarefa(companyId, "create", completa);
  return completa;
};

export default CriarTarefaService;
