import { getIO } from "../../libs/socket";
import Task from "../../models/Task";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";

/**
 * O que toda leitura de tarefa carrega junto: responsável, autor, e o
 * atendimento com o contato — é o que a tela precisa para escrever "ligar
 * para a Maria" e abrir a conversa pelo `uuid`. Montado por INCLUSÃO: nada de
 * `session` da conexão nem do contato inteiro viajando com a lista.
 */
export const INCLUDES_DA_TAREFA = [
  { model: User, as: "user", attributes: ["id", "name", "profilePicUrl"] },
  { model: User, as: "creator", attributes: ["id", "name"] },
  {
    model: Ticket,
    as: "ticket",
    attributes: ["id", "uuid", "status", "contactId", "whatsappId"],
    include: [
      { model: Contact, as: "contact", attributes: ["id", "name", "number"] }
    ]
  },
  { model: Contact, as: "contact", attributes: ["id", "name", "number"] }
];

export const carregarTarefa = async (
  id: number | string
): Promise<Task | null> => Task.findByPk(id, { include: INCLUDES_DA_TAREFA });

/**
 * A tarefa da EMPRESA do token, ou 404. O `companyId` entra na busca, nunca
 * numa conferência depois: um id solto de outro cliente do CRM não pode ser
 * lido, editado nem apagado daqui — e "não existe" e "é de outro" respondem
 * a mesma coisa, para não confirmar ids a quem tenta adivinhar.
 */
export const tarefaDaEmpresa = async (
  id: number | string,
  companyId: number
): Promise<Task> => {
  const tarefa = await Task.findOne({
    where: { id, companyId },
    include: INCLUDES_DA_TAREFA
  });
  if (!tarefa) throw new AppError("ERR_NO_TASK_FOUND", 404);
  return tarefa;
};

/**
 * Avisa as telas: a aba Tarefas, o painel ao lado da conversa, o card do
 * Kanban e o badge do menu escutam o mesmo evento. Vai para o canal da
 * empresa — tarefa é da EQUIPE (todos veem, como a resposta rápida), e o
 * payload é o que a lista já devolve.
 *
 * Nunca lança: script de linha de comando não tem `getIO()`, e uma falha ao
 * AVISAR não pode desfazer a gravação.
 */
export const emitirTarefa = (
  companyId: number,
  action: "create" | "update" | "delete",
  tarefa: Task | { id: number; ticketId?: number | null; contactId?: number | null }
): void => {
  try {
    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit(
      `company-${companyId}-task`,
      { action, task: tarefa }
    );
  } catch (e: any) {
    logger.warn(`[tarefa] socket indisponível: ${e?.message || e}`);
  }
};
