import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import MediaAsset from "../../models/MediaAsset";
import { apagarUploadNaoEnviado } from "../../helpers/apagarUploadNaoEnviado";
import { prepararMidiaParaEnvio } from "../../helpers/prepararMidiaParaEnvio";
import { converterParaNotaDeVoz } from "../../helpers/notaDeVoz";
import {
  TAMANHO_MAXIMO,
  ehNotaDeVozPronta,
  tipoDeMidia
} from "../../helpers/midiaDaBiblioteca";
import { logger } from "../../utils/logger";

interface Request {
  companyId: number;
  name: string;
  media: Express.Multer.File;
}

/**
 * Cadastra um arquivo na biblioteca de mídia da empresa.
 *
 * ## O áudio é convertido AQUI, uma vez — e não no envio
 *
 * Áudio de funil tem de chegar como **nota de voz**, senão soa como um
 * documento anexado em vez de alguém falando. Quem converte no sender é o
 * ramo do gravador do painel, e ele **apaga o arquivo de origem** logo depois
 * (o `.mp3` do gravador não serve para mais nada). Deixar a biblioteca cair
 * nesse ramo destruiria o arquivo no primeiro envio, e o segundo passo do
 * funil sairia mudo.
 *
 * Convertendo no cadastro, o arquivo já nasce Ogg/Opus: o sender reconhece
 * (`ehNotaDeVozPronta`), marca `voice: true` e **não converte nem apaga nada**.
 *
 * ## Falhou, o arquivo não fica
 *
 * O multer grava em `public/` no middleware, ANTES de qualquer validação — é a
 * mesma armadilha que em 2026-08-28 encheu 61% da pasta de mídia com envios
 * recusados. Toda saída de erro daqui apaga o upload.
 */
const CreateMediaAssetService = async ({
  companyId,
  name,
  media
}: Request): Promise<MediaAsset> => {
  const nome = String(name || "").trim();

  const recusar = (mensagem: string, caminho?: string | null): never => {
    apagarUploadNaoEnviado(caminho || media?.path);
    throw new AppError(mensagem, 400);
  };

  if (!media?.path) {
    throw new AppError("Escolha um arquivo.", 400);
  }

  if (!nome) recusar("Dê um nome ao arquivo.");

  if (nome.length > 120) recusar("O nome do arquivo é longo demais.");

  /*
   * O nome repetido é recusado com MENSAGEM, e o índice único é a trava final:
   * dois cliques simultâneos passariam os dois pela consulta. Mesma régua dos
   * motivos de finalização.
   */
  const jaExiste = await MediaAsset.findOne({ where: { companyId, name: nome } });

  if (jaExiste) recusar(`Já existe um arquivo chamado "${nome}".`);

  const tipo = tipoDeMidia(media.mimetype);

  let caminho = media.path;
  let mimetype = media.mimetype;

  if (tipo === "audio" && !ehNotaDeVozPronta(mimetype)) {
    const convertido = await converterParaNotaDeVoz(media.path);

    if (!convertido) {
      recusar(
        "Não consegui preparar este áudio. Tente um arquivo .mp3, .m4a ou .ogg."
      );
    }

    /*
     * O original sai: quem vai ao cliente é o `.ogg`, e guardar os dois só
     * duplicaria o disco. Aqui apagar é seguro — o arquivo tem segundos de
     * vida e nenhuma linha do banco aponta para ele ainda.
     */
    apagarUploadNaoEnviado(media.path);

    caminho = convertido as string;
    mimetype = "audio/ogg";
  } else {
    /*
     * Comprime vídeo grande e deduplica pelo hash do conteúdo, nesta ordem —
     * comprimir depois de deduplicar deixaria o nome apontando para um
     * conteúdo que deixou de existir. Ele altera `media.path` no lugar.
     */
    await prepararMidiaParaEnvio(media);
    caminho = media.path;
  }

  let tamanho = 0;

  try {
    tamanho = fs.statSync(caminho).size;
  } catch {
    recusar("O arquivo não chegou inteiro. Tente de novo.", caminho);
  }

  if (tamanho > TAMANHO_MAXIMO) {
    recusar(
      `O arquivo tem ${(tamanho / 1024 / 1024).toFixed(1)} MB e o limite é 16 MB — é o teto da Cloud API, e acima dele a Meta recusa o envio.`,
      caminho
    );
  }

  const asset = await MediaAsset.create({
    companyId,
    name: nome,
    /*
     * Só o NOME do arquivo. Quem monta a URL é o getter do model — gravar a
     * URL pronta amarraria a linha ao host.
     */
    fileName: path.basename(caminho),
    mediaType: tipo,
    mimetype,
    size: tamanho
  } as any);

  logger.info(
    `[midia] empresa ${companyId} cadastrou "${nome}" (${tipo}, ${Math.round(
      tamanho / 1024
    )} KB) como ${path.basename(caminho)}`
  );

  return asset;
};

export default CreateMediaAssetService;
