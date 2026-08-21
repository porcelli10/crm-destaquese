import AppError from "../../errors/AppError";
import TicketEvent from "../../models/TicketEvent";
import Ticket from "../../models/Ticket";
import User from "../../models/User";

interface Request {
  ticketId: number | string;
  companyId: number;
}

/**
 * A linha do tempo de um atendimento, do mais antigo para o mais novo.
 *
 * **Não pagina, de propósito.** Diferente das mensagens (que chegam aos
 * milhares e por isso vêm de 20 em 20), os acontecimentos de um atendimento se
 * contam nos dedos — aceitar, transferir, mudar de coluna, finalizar. Paginar
 * exigiria casar duas paginações diferentes na mesma tela para intercalar por
 * data, que é muito trabalho para resolver um problema que não existe.
 *
 * O `companyId` entra na BUSCA do ticket, não numa conferência depois: sem
 * isso um id solto devolveria a movimentação do atendimento de outro cliente
 * do CRM.
 */
const ListTicketEventsService = async ({
  ticketId,
  companyId
}: Request): Promise<TicketEvent[]> => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id"]
  });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  return TicketEvent.findAll({
    where: { ticketId: ticket.id, companyId },
    include: [
      {
        // Só o nome. Nada mais do usuário tem por que viajar junto de um
        // marcador de conversa — a mesma régua do autor da mensagem.
        model: User,
        as: "user",
        attributes: ["id", "name"]
      }
    ],
    order: [["createdAt", "ASC"]]
  });
};

export default ListTicketEventsService;
