import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Contact from "../../models/Contact";
import ContactCustomField from "../../models/ContactCustomField";
import { isNil } from "lodash";

// Celulares do Brasil (55 + DDD) chegam ora COM o 9º dígito (13 dígitos), ora
// SEM (12) — o WhatsApp omite o 9 no jid de vários DDDs (ex.: 92, 97). Geramos
// as duas variantes para o lookup encontrar o contato existente e não duplicar
// a mesma pessoa. Só afeta números 55 do tamanho certo; números com os últimos
// 8 dígitos diferentes geram variantes diferentes, então nunca funde pessoas
// distintas.
const brazilianNumberVariants = (n: string): string[] => {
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
interface ExtraInfo extends ContactCustomField {
  name: string;
  value: string;
}

interface Request {
  name: string;
  number: string;
  isGroup: boolean;
  email?: string;
  profilePicUrl?: string;
  companyId: number;
  extraInfo?: ExtraInfo[];
  whatsappId?: number;
}

const CreateOrUpdateContactService = async ({
  name,
  number: rawNumber,
  profilePicUrl,
  isGroup,
  email = "",
  companyId,
  extraInfo = [],
  whatsappId
}: Request): Promise<Contact> => {
  const number = isGroup ? rawNumber : rawNumber.replace(/[^0-9]/g, "");

  const io = getIO();
  let contact: Contact | null;

  contact = await Contact.findOne({
    where: {
      number: isGroup ? number : { [Op.in]: brazilianNumberVariants(number) },
      companyId
    }
  });

  if (contact) {
    contact.update({ profilePicUrl });
    console.log(contact.whatsappId)
    if (isNil(contact.whatsappId === null)) {
      contact.update({
        whatsappId
      });
    }
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "update",
      contact
    });
  } else {
    contact = await Contact.create({
      name,
      number,
      profilePicUrl,
      email,
      isGroup,
      extraInfo,
      companyId,
      whatsappId
    });

    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "create",
      contact
    });
  }

  return contact;
};

export default CreateOrUpdateContactService;
