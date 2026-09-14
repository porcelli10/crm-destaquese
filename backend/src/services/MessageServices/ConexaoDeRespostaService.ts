import { Op } from "sequelize";

import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";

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
 * Escolhe por qual conexão a API externa responde a um número: **por onde o
 * cliente escreveu por último**.
 *
 * O token de `POST /api/messages/send` identifica a EMPRESA e uma conexão. O
 * agente de IA tem UM token por cliente — mas a empresa pode ter mais de um
 * número, e o cliente escreve para qualquer um deles. Respondendo pela conexão
 * do token, a mensagem sai por um número com o qual o cliente nunca falou:
 *
 * - no WhatsApp a Meta recusa com 131047 (janela de 24h fechada NAQUELE
 *   número), e ainda nasce um segundo atendimento do contato, na conexão
 *   errada, que a tela mostra "fora da janela" — enquanto a conversa real
 *   segue sem resposta na outra. Medido em 2026-09-14 na Maxtec (empresa 28,
 *   dois números): 15 atendimentos assim em 7 dias, e o cliente da O.S.
 *   13993 esperando resposta o dia inteiro;
 * - no Instagram o "número" é o IGSID, a Cloud API aceita o POST (200) e
 *   recusa depois com 131026. Medido no mesmo dia na Empresa 1.
 *
 * A régua: a conexão do atendimento em que o contato mandou a mensagem
 * RECEBIDA mais recente. É ela que tem a janela de 24h aberta, e é para ela
 * que o cliente está olhando. Contato que nunca escreveu (a empresa está
 * iniciando a conversa) fica na conexão do token, como sempre.
 *
 * O contato é procurado por TODAS as grafias do 9º dígito: o agente devolve o
 * número como o recebeu, e o CRM pode tê-lo gravado na outra.
 */
const ConexaoDeRespostaService = async ({
  number,
  companyId,
  conexaoDoToken
}: Request): Promise<Resultado> => {
  const semDesvio: Resultado = { whatsapp: conexaoDoToken, contact: null };

  const contact = await Contact.findOne({
    where: { number: { [Op.in]: brazilianNumberVariants(number) }, companyId }
  });
  if (!contact) return semDesvio;

  const tickets = await Ticket.findAll({
    where: { contactId: contact.id, companyId },
    attributes: ["id", "whatsappId"]
  });
  const ticketIds = tickets.map(t => t.id);
  if (!ticketIds.length) return semDesvio;

  // A última mensagem RECEBIDA do contato, em qualquer conexão da empresa.
  // Pelo ticket, e não por `Messages.contactId`: a coluna não tem índice, e a
  // de (companyId, ticketId) tem.
  const ultimaRecebida = await Message.findOne({
    where: { companyId, ticketId: { [Op.in]: ticketIds }, fromMe: false },
    attributes: ["ticketId"],
    order: [["createdAt", "DESC"]]
  });
  if (!ultimaRecebida) return semDesvio;

  const ticket = tickets.find(t => t.id === ultimaRecebida.ticketId);
  if (!ticket?.whatsappId || ticket.whatsappId === conexaoDoToken.id) {
    return semDesvio;
  }

  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp || whatsapp.companyId !== companyId) return semDesvio;

  return { whatsapp, contact };
};

export default ConexaoDeRespostaService;
