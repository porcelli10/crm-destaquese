import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import FindContactByNumber from "../../helpers/FindContactByNumber";

interface Request {
  whatsappId: number;
  number?: string;
  ticketId?: number;
}

interface Response {
  companyId: number;
  ticket: Ticket;
  contact: Contact;
}

/**
 * Localiza o card (ticket + contato) que uma rota da API externa recebeu,
 * pelo `ticketId` ou pelo `number` — a mesma régua do `GetKanbanLeadService`
 * e do `MoveKanbanCardService`: atendimento aberto/pendente mais recente,
 * senão o mais recente de todos. Busca tolerante ao 9º dígito e NUNCA cria
 * contato.
 *
 * Existe para que as rotas novas de leitura (mensagens, lead enriquecido)
 * não repitam a lógica, e para que "telefone como identificador" valha em
 * todas elas da mesma forma — era um dos pontos bons do CRM antigo (DKW), em
 * que o negócio era endereçado pelo número.
 */
const LocalizarCardViaApiService = async ({
  whatsappId,
  number,
  ticketId
}: Request): Promise<Response> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  const { companyId } = whatsapp;

  let ticket: Ticket | null = null;
  let contact: Contact | null = null;

  if (ticketId) {
    ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      include: [{ model: Contact, as: "contact" }]
    });
    contact = ticket?.contact || null;
  } else {
    if (!number) {
      throw new AppError("Informe o número ou o ticketId", 400);
    }
    contact = await FindContactByNumber(number, companyId);
    if (!contact) {
      throw new AppError("Contato não encontrado", 404);
    }
    ticket =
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
  }

  if (!ticket || !contact) {
    throw new AppError("Nenhum atendimento encontrado para este lead", 404);
  }

  return { companyId, ticket, contact };
};

export default LocalizarCardViaApiService;
