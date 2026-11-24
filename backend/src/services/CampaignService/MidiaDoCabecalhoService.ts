import fs from "fs";
import path from "path";

import CampaignChannel from "../../models/CampaignChannel";
import MediaAsset from "../../models/MediaAsset";
import Whatsapp from "../../models/Whatsapp";
import uploadConfig from "../../config/upload";
import { uploadOfficialMedia } from "../WABAServices/whatsappOfficialApi";
import { TipoDeCabecalho } from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";

/**
 * A mídia do cabeçalho do template de uma campanha, pronta para o envio.
 *
 * Sobe o arquivo da biblioteca à Meta UMA vez e reaproveita o id: mandar a
 * mesma imagem para dez mil contatos subindo-a a cada um seriam dez mil
 * uploads, e o ritmo da campanha é de um envio a cada poucos segundos. A Meta
 * mantém a mídia por 30 dias; o cache vale 20, para nunca usar um id no limite.
 */

const VINTE_DIAS_EM_MS = 20 * 24 * 60 * 60 * 1000;

/** O id guardado ainda serve? Sem data, não: não há como saber a idade. */
export const cacheDaMidiaValido = (
  idNaMeta: string | null | undefined,
  gravadoEm: Date | string | null | undefined,
  agora: number = Date.now()
): boolean => {
  if (!idNaMeta || !gravadoEm) return false;
  const quando = new Date(gravadoEm).getTime();
  if (!Number.isFinite(quando)) return false;
  return agora - quando < VINTE_DIAS_EM_MS && agora >= quando;
};

export interface CabecalhoPronto {
  tipo: TipoDeCabecalho;
  mediaId: string;
  filename?: string;
  /**
   * O nome do arquivo em `public/`, para o HISTÓRICO da conversa. Sem ele o
   * template saía com a imagem e o CRM gravava só o texto (Clube do Bronze,
   * 24/11): quem olhava o atendimento concluía que a imagem não tinha ido.
   */
  arquivo?: string;
}

/**
 * Disparos do mesmo canal chegam em paralelo (um job por contato), todos
 * pedindo a mídia ao mesmo tempo no primeiro envio. Sem isto cada um subiria o
 * arquivo: é o upload em massa que o cache existe para evitar.
 */
const emVoo = new Map<number, Promise<CabecalhoPronto>>();

export const obterMidiaDoCabecalho = async (
  canal: CampaignChannel,
  whatsapp: Whatsapp,
  companyId: number
): Promise<CabecalhoPronto | null> => {
  if (!canal?.headerMediaId) return null;

  // O `companyId` entra na busca: um id de outra empresa não existe aqui.
  const asset = await MediaAsset.findOne({
    where: { id: canal.headerMediaId, companyId }
  });

  if (!asset) {
    throw new Error("a mídia do cabeçalho não foi encontrada na biblioteca");
  }

  const tipo = asset.mediaType as TipoDeCabecalho;
  const filename = asset.name || undefined;
  const arquivo = path.basename(String(asset.getDataValue("fileName") || "")) || undefined;

  if (cacheDaMidiaValido(canal.headerMetaMediaId, canal.headerMetaMediaAt)) {
    return { tipo, mediaId: canal.headerMetaMediaId as string, filename, arquivo };
  }

  const pendente = emVoo.get(canal.id);
  if (pendente) return pendente;

  const subida = (async (): Promise<CabecalhoPronto> => {
    // O valor cru: o getter do model devolve a URL, e o upload lê do DISCO.
    const nomeNoDisco = asset.getDataValue("fileName") as string;
    const caminho = path.join(uploadConfig.directory, path.basename(nomeNoDisco));

    if (!fs.existsSync(caminho)) {
      throw new Error("o arquivo da mídia do cabeçalho não está mais no servidor");
    }

    const mediaId = await uploadOfficialMedia({
      whatsapp,
      fileBuffer: fs.readFileSync(caminho),
      mimetype: asset.mimetype,
      filename: asset.name || nomeNoDisco
    });

    if (!mediaId) throw new Error("a Meta não devolveu o id da mídia");

    await canal.update({
      headerMetaMediaId: mediaId,
      headerMetaMediaAt: new Date()
    });

    logger.info(
      `[campanha ${canal.campaignId}] mídia do cabeçalho subida à Meta (${asset.mediaType}, ${asset.name})`
    );

    return { tipo, mediaId, filename, arquivo };
  })();

  emVoo.set(canal.id, subida);

  try {
    return await subida;
  } finally {
    emVoo.delete(canal.id);
  }
};
