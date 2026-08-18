import { Op } from "sequelize";
import Contact from "../models/Contact";
import Ticket from "../models/Ticket";
import { logger } from "../utils/logger";
import { brazilianNumberVariants } from "./numeroBrasileiro";

// A regra do 9º dígito mora em `helpers/numeroBrasileiro`, para quem só precisa
// dela não carregar os models junto. Reexportada aqui porque é daqui que o resto
// do sistema sempre a importou — mover o import de cinco arquivos não traria
// nada e arriscaria esquecer um.
export { brazilianNumberVariants };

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
