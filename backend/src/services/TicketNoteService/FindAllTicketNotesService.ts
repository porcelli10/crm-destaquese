import TicketNote from "../../models/TicketNote";
import Contact from "../../models/Contact";

const FindAllTicketNotesService = async (
  companyId: number
): Promise<TicketNote[]> => {
  const ticketNote = await TicketNote.findAll({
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
  return ticketNote;
};

export default FindAllTicketNotesService;
