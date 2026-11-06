import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { emailParaMeta } from "../../helpers/publicoDaMeta";
import { getIO } from "../../libs/socket";

interface Request {
  whatsappId: number | string;
  number: string;
  email: string;
}

interface Response {
  contactId: number;
  email: string;
  atualizado: boolean;
  motivo?: string;
}

/**
 * O agente de IA recebeu o e-mail do cliente na conversa (ao agendar) e espelha
 * aqui, no campo E-mail do CONTATO.
 *
 * Por que existe (06/11): o e-mail ficava só no convite da agenda do agente. O
 * envio de conversão à Meta pelo modo "CRM" e os públicos de remarketing leem
 * `contact.email` — sem ele o evento vai só com o telefone e casa com menos gente.
 *
 * O e-mail que o cliente DISSE vence o que estiver no campo, mesma regra do
 * nome (`SetContactNameFromAgentService`). O que não parece e-mail é recusado
 * (400) em vez de gravado: lixo no campo viraria hash que não casa com ninguém.
 */
const SetContactEmailFromAgentService = async ({
  whatsappId,
  number,
  email
}: Request): Promise<Response> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Conexão não encontrada", 404);
  }
  const { companyId } = whatsapp;

  const limpo = emailParaMeta(email);
  if (!limpo) {
    throw new AppError("Informe um e-mail válido em 'email'", 400);
  }

  const contact = await FindContactByNumber(number, companyId);
  if (!contact) {
    throw new AppError("Contato não encontrado", 404);
  }

  if ((contact.email || "").trim().toLowerCase() === limpo) {
    return {
      contactId: contact.id,
      email: limpo,
      atualizado: false,
      motivo: "contato já está com esse e-mail"
    };
  }

  await contact.update({ email: limpo });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
    action: "update",
    contact
  });

  return { contactId: contact.id, email: limpo, atualizado: true };
};

export default SetContactEmailFromAgentService;
