import TicketNote from "../../models/TicketNote";
import Contact from "../../models/Contact";
import AppError from "../../errors/AppError";

const ShowTicketNoteService = async (
  id: string | number,
  companyId?: number
): Promise<TicketNote> => {
  const ticketNote = await TicketNote.findByPk(id);

  if (!ticketNote) {
    throw new AppError("ERR_NO_TICKETNOTE_FOUND", 404);
  }

  if (companyId !== undefined) {
    const contact = await Contact.findByPk(ticketNote.contactId);
    if (!contact || Number(contact.companyId) !== Number(companyId)) {
      throw new AppError("ERR_NO_PERMISSION", 403);
    }
  }

  return ticketNote;
};

export default ShowTicketNoteService;
