import { Op } from "sequelize";

import MediaAsset from "../../models/MediaAsset";
import { TipoDeMidia } from "../../helpers/midiaDaBiblioteca";

interface Request {
  companyId: number;
  /** filtra o seletor: um passo de áudio não deve oferecer PDF */
  mediaType?: TipoDeMidia | string | null;
  searchParam?: string | null;
}

/**
 * A biblioteca de mídia da empresa.
 *
 * Sem paginação de propósito: a lista é do tamanho do que a loja subiu à mão, e
 * um seletor que pagina obriga a procurar em duas telas o arquivo que a pessoa
 * acabou de cadastrar. Se um dia passar de algumas centenas, o lugar de paginar
 * é aqui — e aí a busca já existe.
 */
const ListMediaAssetsService = async ({
  companyId,
  mediaType,
  searchParam
}: Request): Promise<MediaAsset[]> => {
  const where: any = { companyId };

  if (mediaType) where.mediaType = mediaType;

  const busca = String(searchParam || "").trim();

  if (busca) {
    where.name = { [Op.iLike]: `%${busca}%` };
  }

  return MediaAsset.findAll({ where, order: [["name", "ASC"]] });
};

export default ListMediaAssetsService;
