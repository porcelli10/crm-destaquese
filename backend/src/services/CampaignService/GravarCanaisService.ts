import AppError from "../../errors/AppError";
import CampaignChannel from "../../models/CampaignChannel";
import {
  normalizarCanais,
  oQueFaltaNoCanal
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
const GravarCanaisService = async (
  campaignId: number,
  entrada: any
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
