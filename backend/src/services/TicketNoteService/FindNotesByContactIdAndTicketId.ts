import TicketNote from "../../models/TicketNote";
import User from "../../models/User";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";

interface Params {
  /** Opcional desde 2026-09-18: o card do Kanban só tem o ticket em mãos. */
  contactId?: number | string;
  ticketId: number | string;
  /**
   * A empresa do token. Até 2026-09-18 a listagem NÃO escopava por empresa:
   * qualquer usuário logado de qualquer cliente do CRM lia as observações de
   * um atendimento alheio trocando dois números na query string. O escopo
   * entra pelo JOIN com o ticket, que é quem carrega o `companyId`.
   */
  companyId: number;
}

/**
 * As notas de um atendimento, da mais nova para a mais antiga — o histórico
 * que a conversa (gaveta do contato) e o card do Kanban mostram. É UMA lista
 * para as duas telas, de propósito: a anotação feita no quadro tem de aparecer
 * na conversa, e vice-versa.
 */
const FindNotesByContactIdAndTicketId = async ({
  contactId,
  ticketId,
  companyId
}: Params): Promise<TicketNote[]> => {
  const notes: TicketNote[] = await TicketNote.findAll({
    where: {
      ticketId,
      ...(contactId ? { contactId } : {})
    },
    include: [
      { model: User, as: "user", attributes: ["id", "name", "email"] },
      { model: Contact, as: "contact", attributes: ["id", "name"] },
      {
        model: Ticket,
        as: "ticket",
        attributes: ["id", "status", "createdAt"],
        where: { companyId },
        required: true
      }
    ],
    order: [["createdAt", "DESC"]]
  });

  return notes;
};

export default FindNotesByContactIdAndTicketId;
