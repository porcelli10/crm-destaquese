import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import AppError from "../../errors/AppError";

export interface VinculoDaTarefa {
  ticketId: number | null;
  contactId: number | null;
}

/**
 * Resolve a quem a tarefa pertence, a partir do que a tela mandou.
 *
 * Dois caminhos:
 *
 * - **`ticketId`** — a conversa e o card do Kanban: o atendimento é procurado
 *   NA EMPRESA do token e o contato vem dele, nunca do corpo.
 * - **`contactId`** — a aba Tarefas, onde a pessoa escolhe o CLIENTE num
 *   campo de busca (ela não conhece id de ticket). O contato é conferido
 *   contra a empresa e o atendimento é o **mais recente** dele, em qualquer
 *   situação: é onde a tarefa aparece no Kanban e ao lado da conversa. Cliente
 *   sem atendimento nenhum fica só com o contato — a tarefa mostra o nome e
 *   não aparece em card nenhum (o vínculo é fotografia, não se refaz quando um
 *   atendimento nascer depois).
 *
 * `null` explícito nos dois desamarra. `undefined` é "não mexa" — quem chama
 * decide o que fazer com isso.
 */
export const resolverVinculo = async (
  companyId: number,
  ticketId?: number | string | null,
  contactId?: number | string | null
): Promise<VinculoDaTarefa | undefined> => {
  if (ticketId) {
    const ticket = await Ticket.findOne({
      where: { id: Number(ticketId), companyId },
      attributes: ["id", "contactId"]
    });
    if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);
    return { ticketId: ticket.id, contactId: ticket.contactId };
  }

  if (contactId) {
    const contato = await Contact.findOne({
      where: { id: Number(contactId), companyId },
      attributes: ["id"]
    });
    if (!contato) throw new AppError("ERR_NO_CONTACT_FOUND", 404);
    const ticket = await Ticket.findOne({
      where: { contactId: contato.id, companyId },
      attributes: ["id"],
      order: [["updatedAt", "DESC"]]
    });
    return { ticketId: ticket ? ticket.id : null, contactId: contato.id };
  }

  if (ticketId === null || contactId === null) {
    return { ticketId: null, contactId: null };
  }

  return undefined;
};
