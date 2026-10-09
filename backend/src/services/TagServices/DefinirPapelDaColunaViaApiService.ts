import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Tag from "../../models/Tag";
import { toPapelDeColuna } from "../../helpers/papelDaColuna";

interface Request {
  whatsappId: number;
  tagId: number;
  /** 'scheduled' | 'no_show' | 'closed' | 'lost' | 'other' | "" (limpa) */
  papel: string | null | undefined;
}

/**
 * API externa (token da CONEXÃO): define o PAPEL de uma coluna do Kanban para
 * os relatórios — o mesmo seletor "Esta coluna significa" da tela, só que
 * chamado pelo Rafael quando o cliente responde no grupo "a partir de PRONTO
 * já é fechado" (09/10/2026).
 *
 * A empresa vem da conexão do token, nunca do corpo: uma coluna de outra
 * empresa devolve 404, não 403 — não confirma que o id existe.
 */
const DefinirPapelDaColunaViaApiService = async ({
  whatsappId,
  tagId,
  papel
}: Request): Promise<{ id: number; name: string; papel: string | null }> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) throw new AppError("Não foi possível realizar a operação", 404);

  const limpo = papel === undefined || papel === null || String(papel).trim() === "";
  const valor = limpo ? null : toPapelDeColuna(papel);
  if (!limpo && !valor) throw new AppError("ERR_INVALID_PAPEL", 400);

  const tag = await Tag.findOne({
    where: { id: Number(tagId), companyId: whatsapp.companyId, kanban: 1 }
  });
  if (!tag) throw new AppError("Coluna não encontrada", 404);

  await tag.update({ papel: valor } as any);
  return { id: tag.id, name: tag.name, papel: valor };
};

export default DefinirPapelDaColunaViaApiService;
