import AppError from "../../errors/AppError";
import TicketNote from "../../models/TicketNote";
import Contact from "../../models/Contact";

interface TicketNoteData {
  note: string;
  id?: number | string;
  companyId?: number;
}

const UpdateTicketNoteService = async (
  ticketNoteData: TicketNoteData
): Promise<TicketNote> => {
  const { id, note, companyId } = ticketNoteData;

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

  await ticketNote.update({
    note
  });

  return ticketNote;
};

export default UpdateTicketNoteService;
