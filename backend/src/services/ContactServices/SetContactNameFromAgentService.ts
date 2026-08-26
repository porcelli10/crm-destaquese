import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import FindContactByNumber, {
  brazilianNumberVariants
} from "../../helpers/FindContactByNumber";
import { getIO } from "../../libs/socket";

interface Request {
  whatsappId: number | string;
  number: string;
  name: string;
}

interface Response {
  contactId: number;
  name: string;
  atualizado: boolean;
  motivo?: string;
}

/**
 * O agente de IA descobriu o nome do cliente na conversa e espelha aqui, no
 * campo Nome do CONTATO — é o nome que a equipe vê no ticket e nos cards.
 *
 * A trava que importa: só grava quando o contato ainda NÃO tem nome de gente.
 * O CreateOrUpdateContactService nunca sobrescreve nome existente, e essa
 * filosofia vale dobrado para um robô — se uma atendente corrigiu o nome à
 * mão, a palavra dela fica. "Não tem nome de gente" = o nome atual está vazio
 * ou é o próprio número do contato (com ou sem o 9º dígito), que é como o
 * contato nasce quando o WhatsApp não entrega o nome do perfil.
 */
const SetContactNameFromAgentService = async ({
  whatsappId,
  number,
  name
}: Request): Promise<Response> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Conexão não encontrada", 404);
  }
  const { companyId } = whatsapp;

  const limpo = String(name || "").trim();
  if (!limpo) {
    throw new AppError("Informe o nome em 'name'", 400);
  }

  const contact = await FindContactByNumber(number, companyId);
  if (!contact) {
    throw new AppError("Contato não encontrado", 404);
  }

  const atual = (contact.name || "").trim();
  const atualSoDigitos = atual.replace(/\D/g, "");
  const semNomeDeGente =
    !atual ||
    (atualSoDigitos === atual &&
      brazilianNumberVariants(contact.number).includes(atualSoDigitos));

  if (!semNomeDeGente) {
    return {
      contactId: contact.id,
      name: contact.name,
      atualizado: false,
      motivo: "contato já tem nome; não sobrescrevo"
    };
  }

  await contact.update({ name: limpo });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
    action: "update",
    contact
  });

  return { contactId: contact.id, name: limpo, atualizado: true };
};

export default SetContactNameFromAgentService;
