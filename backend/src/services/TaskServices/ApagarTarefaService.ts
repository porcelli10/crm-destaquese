import AppError from "../../errors/AppError";
import { emitirTarefa, tarefaDaEmpresa } from "./comum";

interface Request {
  id: number | string;
  companyId: number;
  actorId: number;
  profile: string;
}

/**
 * Quem criou ou é responsável apaga; admin apaga qualquer uma. A tarefa é
 * patrimônio da equipe (como a resposta rápida), mas apagar a de um colega
 * sem ser admin é o tipo de coisa que some sem ninguém saber por quê.
 */
const ApagarTarefaService = async ({
  id,
  companyId,
  actorId,
  profile
}: Request): Promise<void> => {
  const tarefa = await tarefaDaEmpresa(id, companyId);
  const minha =
    Number(tarefa.userId) === Number(actorId) ||
    Number(tarefa.createdBy) === Number(actorId);
  if (profile !== "admin" && !minha) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { id: tarefaId, ticketId, contactId } = tarefa;
  await tarefa.destroy();
  emitirTarefa(companyId, "delete", { id: tarefaId, ticketId, contactId });
};

export default ApagarTarefaService;
