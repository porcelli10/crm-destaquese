import { Sequelize, Filterable } from "sequelize";
import QuickMessage from "../../models/QuickMessage";
import User from "../../models/User";
import QuickMessageCategory from "../../models/QuickMessageCategory";

interface Request {
  searchParam?: string;
  pageNumber?: string;
  companyId: number | string;
  /** id da categoria, ou "none" para as sem categoria; vazio = todas. */
  categoryId?: string;
}

interface Response {
  records: QuickMessage[];
  count: number;
  hasMore: boolean;
}

/**
 * A tela de gerenciamento — mesma régua do atalho "/": as respostas são da
 * EMPRESA, não de quem as digitou. Ver `FindService` para o porquê.
 *
 * O autor vem no include para a coluna "Criado por" da tabela. Sem ela, numa
 * lista que agora mistura o material de todo mundo, ninguém saberia a quem
 * perguntar antes de corrigir a frase de um colega — e a empresa 15 tem dez
 * pares de atalhos repetidos esperando alguém decidir qual fica.
 */
const ListService = async ({
  searchParam = "",
  pageNumber = "1",
  companyId,
  categoryId
}: Request): Promise<Response> => {
  const sanitizedSearchParam = searchParam.toLocaleLowerCase().trim();

  const whereCondition: Filterable["where"] = {
    shortcode: Sequelize.where(
      Sequelize.fn("LOWER", Sequelize.col("QuickMessage.shortcode")),
      "LIKE",
      `%${sanitizedSearchParam}%`
    ),
    companyId
  };

  if (categoryId === "none") {
    (whereCondition as any).categoryId = null;
  } else if (categoryId && Number.isInteger(Number(categoryId))) {
    (whereCondition as any).categoryId = Number(categoryId);
  }

  const limit = 20;
  const offset = limit * (+pageNumber - 1);

  const { count, rows: records } = await QuickMessage.findAndCountAll({
    where: whereCondition,
    // `belongsTo` não multiplica linha, então o `count` continua correto e o
    // Sequelize resolve isto num JOIN — mas a coluna do filtro precisa ir
    // QUALIFICADA (`QuickMessage.shortcode`): com o JOIN em cena, o nome solto
    // é o tipo de ambiguidade que só aparece em runtime, no banco.
    include: [
      { model: User, as: "user", attributes: ["id", "name"] },
      { model: QuickMessageCategory, as: "category", attributes: ["id", "name"] }
    ],
    limit,
    offset,
    order: [["shortcode", "ASC"]]
  });

  const hasMore = count > offset + records.length;

  return {
    records,
    count,
    hasMore
  };
};

export default ListService;
