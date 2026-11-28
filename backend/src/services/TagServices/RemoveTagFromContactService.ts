import { Op } from "sequelize";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { reagirAEtiquetasDoAtendimento } from "../TicketServices/EtiquetaQuePausaAgenteService";
import FindContactByNumber from "../../helpers/FindContactByNumber";

interface Request {
  whatsappId: number;
  number: string;
  tag: string;
}

/**
 * Remove uma tag do atendimento de um contato identificado pelo número.
 * Usado pela API externa (autenticada pelo token da conexão). Espelha
 * AddTagToContactService.
 */
const RemoveTagFromContactService = async ({
  whatsappId,
  number,
  tag
}: Request) => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  const { companyId } = whatsapp;

  if (!number) {
    throw new AppError("O número é obrigatório", 400);
  }
  if (!tag) {
    throw new AppError("A tag é obrigatória", 400);
  }

  // Busca tolerante ao 9º dígito (celular BR). NÃO cria contato: só localiza.
  const contact = await FindContactByNumber(number, companyId);
  if (!contact) {
    throw new AppError("Contato não encontrado", 404);
  }

  // Atendimento ativo (aberto/aguardando); senão o mais recente.
  const ticket =
    (await Ticket.findOne({
      where: {
        contactId: contact.id,
        companyId,
        status: { [Op.or]: ["open", "pending"] }
      },
      order: [["id", "DESC"]]
    })) ||
    (await Ticket.findOne({
      where: { contactId: contact.id, companyId },
      order: [["id", "DESC"]]
    }));

  if (!ticket) {
    throw new AppError("Nenhum atendimento encontrado para este contato", 404);
  }

  // Só etiqueta comum: tirar a etiqueta "X" não pode tirar o card da COLUNA "X" (28/11/2026).
  const tagRecord = await Tag.findOne({
    where: { name: String(tag).trim(), companyId, kanban: 0 }
  });

  let removed = false;
  if (tagRecord) {
    const deleted = await TicketTag.destroy({
      where: { ticketId: ticket.id, tagId: tagRecord.id }
    });
    removed = deleted > 0;
  }

  if (removed) {
    await EmitTicketUpdate(ticket.id, companyId);
    reagirAEtiquetasDoAtendimento({
      ticketId: ticket.id,
      companyId,
      removidas: [tagRecord!.id]
    });
  }

  return {
    ticket,
    contact,
    tag: tagRecord,
    removed
  };
};

export default RemoveTagFromContactService;
