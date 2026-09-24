import AppError from "../../errors/AppError";
import QuickMessage from "../../models/QuickMessage";
import categoriaDaResposta from "./categoriaDaResposta";

interface Data {
  shortcode: string;
  message: string;
  id?: number | string;
  companyId?: number;
  categoryId?: unknown;
}

/**
 * Editar NÃO troca o autor.
 *
 * Antes o controller mandava `userId: req.user.id` e o update gravava por
 * cima, o que era inofensivo enquanto cada um só enxergava as próprias. Agora
 * que a lista é da empresa e qualquer atendente pode corrigir a frase de um
 * colega, gravar o editor no lugar do criador faria a coluna "Criado por"
 * mudar de nome a cada correção — e ela existe justamente para saber a quem
 * perguntar antes de mexer.
 *
 * A trava que importa continua sendo o `companyId`: sem ela, um id solto
 * editaria a resposta rápida de outro cliente do CRM.
 */
const UpdateService = async (data: Data): Promise<QuickMessage> => {
  const { id, shortcode, message, companyId } = data;

  const record = await QuickMessage.findByPk(id);

  if (!record) {
    throw new AppError("ERR_NO_TICKETNOTE_FOUND", 404);
  }

  if (companyId !== undefined && Number(record.companyId) !== Number(companyId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const categoryId = await categoriaDaResposta(
    data.categoryId,
    record.companyId
  );

  await record.update({
    shortcode,
    message,
    ...(categoryId === undefined ? {} : { categoryId })
  });

  return record;
};

export default UpdateService;
