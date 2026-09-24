import AppError from "../../errors/AppError";
import QuickMessageCategory from "../../models/QuickMessageCategory";

/**
 * Lê o `categoryId` que veio do corpo e confere contra a EMPRESA.
 *
 * - `undefined`: não mexe (quem salva sem conhecer o campo não apaga a
 *   categoria de ninguém);
 * - `null`, "" ou "none": sem categoria;
 * - id: precisa ser uma categoria desta empresa. O `companyId` entra na
 *   BUSCA — um id solto penduraria a resposta na categoria de outro cliente.
 */
const categoriaDaResposta = async (
  valor: unknown,
  companyId: number | string
): Promise<number | null | undefined> => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "" || valor === "none") return null;

  const id = Number(valor);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError("Categoria inválida.", 400);
  }
  const categoria = await QuickMessageCategory.findOne({
    where: { id, companyId },
    attributes: ["id"]
  });
  if (!categoria) throw new AppError("Categoria não encontrada.", 404);
  return id;
};

export default categoriaDaResposta;
