import AppError from "../../errors/AppError";
import CampaignChannel from "../../models/CampaignChannel";
import MediaAsset from "../../models/MediaAsset";
import {
  normalizarCanais,
  oQueFaltaNoCanal,
  lerCardsDoCarrossel
} from "../../helpers/canaisDaCampanha";
import sequelize from "../../database";

/**
 * Grava os canais de uma campanha, INTEIROS, numa transacao.
 *
 * A tela sabe dizer o estado final e so isso; reconciliar linha a linha
 * obrigaria a tratar "sumiu da lista" como remocao — o mesmo trabalho com mais
 * formas de errar. E a mesma decisao dos webhooks de automacao.
 *
 * ## Valida ANTES de apagar
 *
 * Um erro de digitacao no terceiro canal nao pode zerar os canais da campanha.
 * Sem a transacao, uma falha depois do `destroy` deixaria a campanha **sem
 * canal nenhum** — e uma campanha sem canal dispara para o vazio, sem erro em
 * lugar nenhum.
 */
/** Os tipos de mídia que a Meta aceita no cabeçalho de um template. */
const TIPOS_DE_CABECALHO = ["image", "video", "document"];

const GravarCanaisService = async (
  campaignId: number,
  entrada: any,
  companyId?: number
): Promise<void> => {
  // `undefined` = a tela nao mandou o campo (integracao antiga, edicao
  // parcial). Nao e o mesmo que lista vazia, que seria "tire todos".
  if (entrada === undefined) return;

  const canais = normalizarCanais(entrada);

  const problemas = canais
    .map(c => {
      const falta = oQueFaltaNoCanal(c);
      return falta ? `${c.channel}: ${falta}` : null;
    })
    .filter(Boolean);

  /*
   * Todos os erros de uma vez. Um por vez faria a pessoa salvar tres vezes
   * para achar os tres — a mesma razao da regua de cobranca.
   */
  if (problemas.length) {
    throw new AppError(problemas.join(" "), 400);
  }

  /*
   * A mídia do cabeçalho é conferida contra a EMPRESA, na mesma busca: um id
   * solto penduraria na campanha o arquivo de outro cliente do CRM, e ele
   * sairia para os contatos deste. E o tipo precisa ser algo que o cabeçalho
   * de um template aceita — áudio a Meta não aceita em template de forma
   * nenhuma.
   */
  const idsDeMidia = canais
    .map(c => c.headerMediaId)
    .filter((id): id is number => Boolean(id));

  if (idsDeMidia.length) {
    const assets = await MediaAsset.findAll({
      where: { id: idsDeMidia, ...(companyId ? { companyId } : {}) },
      attributes: ["id", "mediaType", "name"]
    });

    for (const id of idsDeMidia) {
      const asset = assets.find(a => a.id === id);
      if (!asset) {
        throw new AppError("A mídia do cabeçalho não existe nesta empresa.", 400);
      }
      if (!TIPOS_DE_CABECALHO.includes(asset.mediaType)) {
        throw new AppError(
          `"${asset.name}" é um arquivo de ${asset.mediaType}; o cabeçalho do template aceita imagem, vídeo ou PDF.`,
          400
        );
      }
    }
  }

  /*
   * As mídias dos cards de um carrossel, pela mesma régua do cabeçalho: da
   * EMPRESA, e imagem ou vídeo (o carrossel não aceita PDF). E todos do mesmo
   * tipo — a Meta aprovou o carrossel com um formato só.
   */
  for (const canal of canais) {
    const cards = lerCardsDoCarrossel(canal.carouselCards) || [];
    const ids = cards.map(c => c.mediaAssetId).filter((id): id is number => Boolean(id));
    if (!ids.length) continue;
    const assets = await MediaAsset.findAll({
      where: { id: ids, ...(companyId ? { companyId } : {}) },
      attributes: ["id", "mediaType", "name"]
    });
    for (const id of ids) {
      const asset = assets.find(a => a.id === id);
      if (!asset) {
        throw new AppError("A mídia de um card do carrossel não existe nesta empresa.", 400);
      }
      if (!["image", "video"].includes(asset.mediaType)) {
        throw new AppError(
          `"${asset.name}" é um arquivo de ${asset.mediaType}; o card do carrossel aceita imagem ou vídeo.`,
          400
        );
      }
    }
  }

  await sequelize.transaction(async transaction => {
    await CampaignChannel.destroy({ where: { campaignId }, transaction });

    if (!canais.length) return;

    await CampaignChannel.bulkCreate(
      canais.map(c => ({ ...c, campaignId })),
      { transaction }
    );
  });
};

export default GravarCanaisService;
