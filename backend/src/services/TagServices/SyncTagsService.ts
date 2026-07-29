import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";

interface Request {
  tags: Tag[];
  ticketId: number;
}

const SyncTags = async ({
  tags,
  ticketId
}: Request): Promise<Ticket | null> => {
  const ticket = await Ticket.findByPk(ticketId, { include: [Tag] });

  const tagList = tags.map(t => ({ tagId: t.id, ticketId }));

  await TicketTag.destroy({ where: { ticketId } });
  await TicketTag.bulkCreate(tagList);

  // O `reload` estava sem `await`: quem recebia o ticket de volta podia ver a
  // lista de tags ANTERIOR. Passou a importar quando as abas começaram a se
  // decidir por tag — o socket levaria o estado velho.
  await ticket?.reload();

  return ticket;
};

export default SyncTags;
