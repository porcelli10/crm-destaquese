import TicketNote from "../../models/TicketNote";
import Contact from "../../models/Contact";
import AppError from "../../errors/AppError";

const DeleteTicketNoteService = async (
  id: string,
  companyId: number
): Promise<void> => {
  const ticketnote = await TicketNote.findOne({
    where: { id },
    include: [
      {
        model: Contact,
        as: "contact",
        where: { companyId },
        required: true,
        attributes: []
      }
    ]
  });

  if (!ticketnote) {
    throw new AppError("ERR_NO_TICKETNOTE_FOUND", 404);
  }

  await ticketnote.destroy();
};

export default DeleteTicketNoteService;
