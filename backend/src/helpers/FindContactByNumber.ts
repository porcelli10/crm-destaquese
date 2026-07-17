import { Op } from "sequelize";
import Contact from "../models/Contact";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";

// Celulares do Brasil (55 + DDD) chegam ora COM o 9º dígito (13 dígitos), ora
// SEM (12) — o WhatsApp omite o 9 no jid de vários DDDs (ex.: 92, 97). Geramos
// as duas variantes para casar o contato existente independente do formato. Só
// afeta números 55 do tamanho certo; números com os últimos 8 dígitos diferentes
// geram variantes diferentes, então nunca funde pessoas distintas.
export const brazilianNumberVariants = (n: string): string[] => {
  const ddd = n.slice(2, 4);
  const rest = n.slice(4);
  if (/^55\d{11}$/.test(n) && rest.startsWith("9")) {
    return [n, `55${ddd}${rest.slice(1)}`]; // com 9 → também sem 9
  }
  if (/^55\d{10}$/.test(n)) {
    return [n, `55${ddd}9${rest}`]; // sem 9 → também com 9
  }
  return [n];
};

/**
 * Busca um contato pelo número tolerando o 9º dígito (celular do Brasil), a
 * mesma lógica usada em CreateOrUpdateContactService. Para grupos (isGroup) faz
 * match EXATO — grupos não têm o problema do 9º dígito (replica o where de grupo
 * do CreateOrUpdateContactService, que também não usa variantes).
 *
 * NÃO cria contato: só faz a BUSCA tolerante. Retorna null se não achar.
 *
 * Se houver contato duplicado (um com 9, outro sem — resíduo antigo, antes do
 * fix), escolhe de forma determinística: o que tem atendimento ativo
 * (open/pending); empate/nenhum → o mais recente por updatedAt. Não apaga nada,
 * só registra em log para posterior mesclagem.
 */
const FindContactByNumber = async (
  number: string,
  companyId: number,
  isGroup = false
): Promise<Contact | null> => {
  const validNumber = String(number).replace(/\D/g, "");
  if (!validNumber) return null;

  const where = isGroup
    ? { number: validNumber, companyId }
    : { number: { [Op.in]: brazilianNumberVariants(validNumber) }, companyId };

  const contacts = await Contact.findAll({
    where,
    order: [["updatedAt", "DESC"]]
  });

  if (contacts.length <= 1) {
    return contacts[0] || null;
  }

  // Duplicata do 9º dígito ainda não mesclada. Escolha determinística.
  logger.warn(
    `FindContactByNumber: ${contacts.length} contatos para ${validNumber} ` +
      `(company ${companyId}) — 9º dígito duplicado. Ids: ${contacts
        .map(c => c.id)
        .join(", ")}. Usando o de atendimento ativo/mais recente.`
  );

  const ids = contacts.map(c => c.id);
  const activeTicket = await Ticket.findOne({
    where: {
      contactId: { [Op.in]: ids },
      companyId,
      status: { [Op.or]: ["open", "pending"] }
    },
    order: [["updatedAt", "DESC"]]
  });

  if (activeTicket) {
    const chosen = contacts.find(c => c.id === activeTicket.contactId);
    if (chosen) return chosen;
  }

  return contacts[0]; // mais recente por updatedAt (ordem acima)
};

export default FindContactByNumber;
