import { Sequelize, Op } from "sequelize";
import Contact from "../../models/Contact";

interface Request {
  searchParam?: string;
  pageNumber?: string;
  companyId: number;
  /**
   * Só os contatos que ENTRARAM no CRM nos últimos N dias (`createdAt`,
   * 2026-11-03). Contato importado entra no dia da importação.
   */
  dias?: string | number;
}

interface Response {
  contacts: Contact[];
  count: number;
  hasMore: boolean;
}

const ListContactsService = async ({
  searchParam = "",
  pageNumber = "1",
  companyId,
  dias
}: Request): Promise<Response> => {
  const n = Number(dias);
  const desde =
    Number.isInteger(n) && n > 0 && n <= 3650
      ? new Date(Date.now() - n * 24 * 60 * 60 * 1000)
      : null;

  const whereCondition = {
    ...(desde ? { createdAt: { [Op.gte]: desde } } : {}),
    [Op.or]: [
      {
        name: Sequelize.where(
          Sequelize.fn("LOWER", Sequelize.col("name")),
          "LIKE",
          `%${searchParam.toLowerCase().trim()}%`
        )
      },
      { number: { [Op.like]: `%${searchParam.toLowerCase().trim()}%` } }
    ],
    companyId: {
      [Op.eq]: companyId
    }
  };
  const limit = 30;
  const offset = limit * (+pageNumber - 1);

  const { count, rows: contacts } = await Contact.findAndCountAll({
    where: whereCondition,
    limit,
    offset,
    order: [["name", "ASC"]]
  });

  const hasMore = count > offset + contacts.length;

  return {
    contacts,
    count,
    hasMore
  };
};

export default ListContactsService;
