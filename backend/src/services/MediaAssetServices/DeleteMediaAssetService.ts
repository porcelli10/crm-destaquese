import AppError from "../../errors/AppError";
import MediaAsset from "../../models/MediaAsset";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import {
  apagarUploadNaoEnviado,
  caminhoNaPastaPublica
} from "../../helpers/apagarUploadNaoEnviado";
import { logger } from "../../utils/logger";

/**
 * Tira um arquivo da biblioteca.
 *
 * ## O arquivo em disco só é apagado se mais ninguém o usa
 *
 * `deduplicarUpload` faz dois cadastros do MESMO conteúdo apontarem para o
 * mesmo arquivo. Apagar o disco olhando só esta linha levaria junto a mídia do
 * outro cadastro — e o sintoma seria um passo de funil mudo, semanas depois,
 * longe de quem apertou excluir.
 *
 * **Na dúvida não apaga**: falha ao contar preserva o arquivo. Um órfão custa
 * disco; apagar o que ainda é referenciado custa a mídia de uma campanha. É a
 * mesma decisão de `limparMidiaDoEnvioFalho`.
 */
const DeleteMediaAssetService = async (
  id: number | string,
  companyId: number
): Promise<void> => {
  const asset = await MediaAsset.findOne({ where: { id, companyId } });

  if (!asset) {
    throw new AppError("ERR_NO_MEDIA_ASSET_FOUND", 404);
  }

  const arquivo = asset.getDataValue("fileName");

  /*
   * Os passos que apontam para ele NÃO impedem a exclusão: a FK é SET NULL, o
   * passo continua existindo com o texto e a tela mostra que ele ficou sem
   * anexo. Recusar aqui obrigaria a caçar os passos um a um para poder trocar
   * uma arte — e o passo mudo é visível, o passo que some não é.
   */
  const passos = await MessageFunnelStep.count({ where: { mediaId: asset.id } });

  let podeApagarOArquivo = false;

  try {
    const outros = await MediaAsset.count({
      where: { fileName: arquivo }
    });

    podeApagarOArquivo = outros <= 1;
  } catch (err: any) {
    logger.warn(
      `[midia] não consegui contar quem usa ${arquivo}; preservando o arquivo: ${err.message}`
    );
  }

  await asset.destroy();

  // O caminho, e não o nome: `apagarUploadNaoEnviado` resolve contra o `cwd`
  // e recusaria (calada) um nome solto. Ver `caminhoNaPastaPublica`.
  if (podeApagarOArquivo) apagarUploadNaoEnviado(caminhoNaPastaPublica(arquivo));

  logger.info(
    `[midia] empresa ${companyId} removeu "${asset.name}"${
      passos ? ` (${passos} passo(s) ficaram sem anexo)` : ""
    }${podeApagarOArquivo ? "" : " — arquivo preservado, outro cadastro usa"}`
  );
};

export default DeleteMediaAssetService;
