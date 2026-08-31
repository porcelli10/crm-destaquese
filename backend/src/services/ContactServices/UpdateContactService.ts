import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import ContactCustomField from "../../models/ContactCustomField";

interface ExtraInfo {
  id?: number;
  name: string;
  value: string;
}
interface ContactData {
  email?: string;
  number?: string;
  name?: string;
  extraInfo?: ExtraInfo[];
  /** `AAAA-MM-DD`. Alimenta a felicitação de aniversário. */
  birthDate?: string | null;
}

interface Request {
  contactData: ContactData;
  contactId: string;
  companyId: number;
}

const UpdateContactService = async ({
  contactData,
  contactId,
  companyId
}: Request): Promise<Contact> => {
  const { email, name, number, extraInfo, birthDate } = contactData;

  const contact = await Contact.findOne({
    where: { id: contactId },
    attributes: [
      "id",
      "name",
      "number",
      "email",
      "companyId",
      "profilePicUrl",
      "birthDate"
    ],
    include: ["extraInfo"]
  });

  if (contact?.companyId !== companyId) {
    throw new AppError("Não é possível alterar registros de outra empresa");
  }

  if (!contact) {
    throw new AppError("ERR_NO_CONTACT_FOUND", 404);
  }

  if (extraInfo) {
    await Promise.all(
      extraInfo.map(async (info: any) => {
        await ContactCustomField.upsert({ ...info, contactId: contact.id });
      })
    );

    await Promise.all(
      contact.extraInfo.map(async oldInfo => {
        const stillExists = extraInfo.findIndex(info => info.id === oldInfo.id);

        if (stillExists === -1) {
          await ContactCustomField.destroy({ where: { id: oldInfo.id } });
        }
      })
    );
  }

  /*
   * `undefined` não é gravado pelo Sequelize, e é isso que permite a um
   * chamador que não conhece o campo (uma tela com bundle antigo, a API
   * externa) salvar o contato sem apagar a data de nascimento.
   *
   * String vazia, essa, vira NULO de propósito: é como a pessoa APAGA uma data
   * digitada errado. Gravar `""` numa coluna DATEONLY estoura no Postgres com
   * _invalid input syntax for type date_, e só na hora de salvar — o mesmo
   * defeito que o `contactId` vazio já causou no lançamento financeiro.
   */
  await contact.update({
    name,
    number,
    email,
    birthDate: birthDate === undefined ? undefined : birthDate || null
  });

  await contact.reload({
    attributes: [
      "id",
      "name",
      "number",
      "email",
      "profilePicUrl",
      "birthDate"
    ],
    include: ["extraInfo"]
  });

  return contact;
};

export default UpdateContactService;
