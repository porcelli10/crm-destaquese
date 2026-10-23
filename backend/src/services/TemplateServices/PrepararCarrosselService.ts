import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import MediaAsset from "../../models/MediaAsset";
import TemplateMedia from "../../models/TemplateMedia";
import Whatsapp from "../../models/Whatsapp";
import uploadConfig from "../../config/upload";
import { uploadOfficialMedia } from "../WABAServices/whatsappOfficialApi";
import { buscarModeloDoTemplate } from "./BuscarCorpoDoTemplateService";
import { corpoDoModelo } from "../../helpers/corpoDoTemplate";
import { VariaveisManuais } from "../../helpers/variaveisDeTemplate";
import {
  cardsDoModelo,
  montarComponentesDoCarrosselParaEnvio,
  registroDoCarrossel
} from "../../helpers/carrosselDoEnvio";

/** O que a tela (ou a campanha) pede para cada card. */
export interface CardPedido {
  /** mídia da biblioteca no lugar da usada na criação; vazio = a da criação */
  mediaAssetId?: number | null;
  variaveis?: VariaveisManuais;
}

/** Um arquivo em `public/` pronto para subir, e de onde ele veio. */
export interface ArquivoDoCard {
  nomeNoDisco: string;
  mimetype: string;
  nomeExibido: string;
}

const MIME_DO_FORMATO: Record<string, string> = { IMAGE: "image/jpeg", VIDEO: "video/mp4" };

const mimeDoArquivo = (nome: string, formato: string): string => {
  const ext = path.extname(nome).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".mp4") return "video/mp4";
  return MIME_DO_FORMATO[formato] || "image/jpeg";
};

/**
 * O arquivo de um card: o escolhido na biblioteca, ou o que foi usado na
 * criação do template (`TemplateMedias` com aquele `cardIndex`).
 *
 * O `companyId` entra na busca da biblioteca: um id solto de outra empresa não
 * existe aqui. E o tipo é conferido — vídeo num carrossel aprovado com imagem a
 * Meta recusa com um erro que não diz qual card.
 */
export const arquivoDoCard = async (
  whatsapp: Whatsapp,
  companyId: number,
  templateName: string,
  languageCode: string,
  indice: number,
  formato: string,
  pedido?: CardPedido
): Promise<ArquivoDoCard> => {
  if (pedido?.mediaAssetId) {
    const asset = await MediaAsset.findOne({
      where: { id: pedido.mediaAssetId, companyId }
    });
    if (!asset) {
      throw new AppError(`A mídia escolhida para o card ${indice + 1} não está na biblioteca.`, 400);
    }
    const esperado = formato === "VIDEO" ? "video" : "image";
    if (asset.mediaType !== esperado) {
      throw new AppError(
        `O card ${indice + 1} precisa de ${esperado === "video" ? "um vídeo" : "uma imagem"}: o carrossel foi aprovado assim.`,
        400
      );
    }
    const nomeNoDisco = asset.getDataValue("fileName") as string;
    return {
      nomeNoDisco,
      mimetype: asset.mimetype || mimeDoArquivo(nomeNoDisco, formato),
      nomeExibido: asset.name || nomeNoDisco
    };
  }

  const midia = await TemplateMedia.findOne({
    where: { whatsappId: whatsapp.id, templateName, language: languageCode, cardIndex: indice }
  });
  if (!midia) {
    throw new AppError(
      `O card ${indice + 1} não tem mídia guardada (o carrossel foi criado fora do CRM). Escolha uma imagem da biblioteca para ele.`,
      400
    );
  }
  const nomeNoDisco = midia.getDataValue("fileName") as string;
  return {
    nomeNoDisco,
    mimetype: mimeDoArquivo(nomeNoDisco, formato),
    nomeExibido: nomeNoDisco
  };
};

/** Sobe um arquivo de `public/` à Meta e devolve o id da mídia. */
export const subirArquivoDoCard = async (
  whatsapp: Whatsapp,
  arquivo: ArquivoDoCard,
  indice: number
): Promise<string> => {
  const caminho = path.join(uploadConfig.directory, path.basename(arquivo.nomeNoDisco));
  if (!fs.existsSync(caminho)) {
    throw new AppError(
      `O arquivo do card ${indice + 1} não está mais no servidor. Escolha outra mídia para ele.`,
      400
    );
  }
  const mediaId = await uploadOfficialMedia({
    whatsapp,
    fileBuffer: fs.readFileSync(caminho),
    mimetype: arquivo.mimetype,
    filename: arquivo.nomeExibido
  });
  if (!mediaId) throw new AppError(`A Meta não devolveu o id da mídia do card ${indice + 1}.`, 400);
  return mediaId;
};

interface Request {
  whatsapp: Whatsapp;
  companyId: number;
  templateName: string;
  languageCode: string;
  variaveisDoCorpo?: VariaveisManuais;
  cards?: CardPedido[];
  /**
   * Quem já tem o id da mídia na Meta (a campanha, que sobe uma vez e reusa)
   * passa aqui; sem isso cada card é subido agora.
   */
  obterMediaId?: (indice: number, arquivo: ArquivoDoCard, formato: string) => Promise<string>;
}

export interface CarrosselPronto {
  components: any[];
  previewBody: string;
  dataJson: string;
}

/**
 * Tudo o que o envio de um carrossel precisa: os `components` da Meta e o
 * registro da conversa. Valida a estrutura contra o template APROVADO (o
 * número de cards é fixo), e não contra o que a tela mandou.
 */
const PrepararCarrosselService = async ({
  whatsapp,
  companyId,
  templateName,
  languageCode,
  variaveisDoCorpo,
  cards,
  obterMediaId
}: Request): Promise<CarrosselPronto> => {
  if (!whatsapp || whatsapp.channel !== "official") {
    throw new AppError("O carrossel só sai por conexão oficial da Meta.", 400);
  }

  const modelo = await buscarModeloDoTemplate(whatsapp, templateName, languageCode);
  if (!modelo) throw new AppError("Template não encontrado nesta conexão.", 404);

  const estrutura = cardsDoModelo(modelo);
  if (!estrutura.length) throw new AppError("Este template não é um carrossel.", 400);

  const arquivos: ArquivoDoCard[] = [];
  const mediaIds: string[] = [];
  // Em série: são no máximo 10, e em paralelo uma falha no meio deixaria
  // uploads órfãos na Meta sem dizer qual card falhou.
  for (let i = 0; i < estrutura.length; i++) {
    const arquivo = await arquivoDoCard(
      whatsapp,
      companyId,
      templateName,
      languageCode,
      i,
      estrutura[i].formato,
      cards?.[i]
    );
    arquivos.push(arquivo);
    mediaIds.push(
      obterMediaId
        ? await obterMediaId(i, arquivo, estrutura[i].formato)
        : await subirArquivoDoCard(whatsapp, arquivo, i)
    );
  }

  let components: any[];
  try {
    components = montarComponentesDoCarrosselParaEnvio(
      modelo,
      variaveisDoCorpo,
      estrutura.map((_, i) => ({ mediaId: mediaIds[i], variaveis: cards?.[i]?.variaveis }))
    );
  } catch (err: any) {
    throw new AppError(err?.message || "Não foi possível montar o carrossel.", 400);
  }

  const registro = registroDoCarrossel(
    modelo,
    corpoDoModelo(modelo) || "",
    variaveisDoCorpo,
    estrutura.map((_, i) => ({
      arquivo: path.basename(arquivos[i].nomeNoDisco),
      variaveis: cards?.[i]?.variaveis
    }))
  );

  return { components, previewBody: registro.body, dataJson: registro.dataJson };
};

export default PrepararCarrosselService;
