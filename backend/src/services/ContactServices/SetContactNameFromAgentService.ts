import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import FindContactByNumber from "../../helpers/FindContactByNumber";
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
 * 26/09 — a trava SAIU (decisão do Fábio). Antes só gravava quando o nome
 * atual estava vazio ou era o próprio número; nome de PERFIL do WhatsApp (que
 * é nome de LOJA: "Lojas Line Cell") passava pela trava e o card ficava com a
 * loja no lugar da pessoa — caso do lead 5511940168813, que disse "Sou Samuel".
 * Agora o nome que o cliente DISSE na conversa vence qualquer nome no campo.
 *
 * ⚠️ Isso inclui nome posto por atendente à mão e anotação livre no campo Nome
 * (uso que existe na Tupã). O agente só chama esta rota quando o nome MUDA no
 * banco dele (`atualizarNomeContato`), ou seja ~1× por lead, não a cada turno.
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

  // Já é exatamente esse nome: não grava nem emite socket (evita UPDATE e
  // repaint à toa quando o agente reenvia o mesmo nome).
  if ((contact.name || "").trim() === limpo) {
    return {
      contactId: contact.id,
      name: contact.name,
      atualizado: false,
      motivo: "contato já está com esse nome"
    };
  }

  await contact.update({ name: limpo });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
    action: "update",
    contact
  });

  // O lead que chegou sem nome não foi cadastrado no GestãoClick; agora dá.
  import("../GestaoClickServices/GestaoClickClienteService")
    .then(m => m.cadastrarLeadNoGestaoClick(contact.id, companyId))
    .catch(() => undefined);

  return { contactId: contact.id, name: limpo, atualizado: true };
};

export default SetContactNameFromAgentService;
