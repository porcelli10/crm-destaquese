import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";

interface Request {
  /** só dígitos — o que o chamador mandou em `number` */
  number: string;
  companyId: number;
  /** a conexão dona do token que autenticou a chamada */
  conexaoDoToken: Whatsapp;
}

interface Resultado {
  whatsapp: Whatsapp;
  /** preenchido só quando a resposta foi desviada para outra conexão */
  contact: Contact | null;
}

/**
 * Escolhe por qual conexão a API externa responde a um número.
 *
 * O token de `POST /api/messages/send` identifica a EMPRESA e uma conexão — a
 * do WhatsApp, na prática: o agente de IA tem UM token por cliente. Mas a
 * conversa pode ter chegado pelo Instagram, e o "número" que o agente devolve
 * é o IGSID do contato. Mandado pela Cloud API, esse id não é telefone: a Meta
 * ACEITA o POST (devolve wamid, a rota responde 200 "Mensagem enviada") e
 * recusa minutos depois pelo webhook de status, com 131026 "undeliverable".
 * A resposta nunca chega, nada acusa na hora, e ainda nasce um segundo
 * atendimento do mesmo contato na conexão errada.
 *
 * Medido em 2026-09-14 (Empresa 1): três respostas do agente para o IGSID
 * 1762770565008265, todas `ack 0`, no ticket 101379 aberto na conexão do
 * WhatsApp — enquanto a conversa real estava no 101377, na conexão 74.
 *
 * A régua: se o número é de um contato da empresa cujo atendimento está numa
 * conexão de Instagram, a resposta sai por ela. Senão vale a conexão do token.
 * O IGSID nunca coincide com um telefone (17 dígitos, sem DDI), então um
 * contato de WhatsApp não tem como cair aqui.
 */
const ConexaoDeRespostaService = async ({
  number,
  companyId,
  conexaoDoToken
}: Request): Promise<Resultado> => {
  const semDesvio: Resultado = { whatsapp: conexaoDoToken, contact: null };

  if (conexaoDoToken.channel === "instagram") return semDesvio;

  // Busca exata: o IGSID não tem as duas grafias do 9º dígito, e o contato de
  // Instagram é sempre gravado com o id cru.
  const contact = await Contact.findOne({ where: { number, companyId } });
  if (!contact) return semDesvio;

  const ticket = await Ticket.findOne({
    where: { contactId: contact.id, companyId },
    include: [
      {
        model: Whatsapp,
        as: "whatsapp",
        required: true,
        where: { channel: "instagram" }
      }
    ],
    order: [["updatedAt", "DESC"]]
  });

  if (!ticket?.whatsapp) return semDesvio;

  return { whatsapp: ticket.whatsapp, contact };
};

export default ConexaoDeRespostaService;
