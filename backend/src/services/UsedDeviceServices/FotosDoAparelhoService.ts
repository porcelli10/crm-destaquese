import crypto from "crypto";
import fs from "fs";
import path from "path";

import AppError from "../../errors/AppError";
import UsedDevice from "../../models/UsedDevice";
import UsedDevicePhoto from "../../models/UsedDevicePhoto";
import {
  EtapaDaFoto,
  MAX_BYTES_DA_FOTO,
  ehEtapa,
  motivoParaRecusarFoto,
  tipoDaImagem
} from "../../helpers/fotoDoAparelho";
import { logger } from "../../utils/logger";

/*
 * Fotos do aparelho na compra e na venda.
 *
 * - O arquivo vai para a RAIZ de `public/` (o bind mount da mídia, que entra
 *   no backup) com nome aleatório: `public/` é servido sem login, e um nome
 *   previsível (id do aparelho) deixaria qualquer um ver a foto de outro.
 * - O upload chega em MEMÓRIA (multer.memoryStorage) e só é gravado depois de
 *   conferido. Pelo `uploadConfig` o arquivo seria escrito antes, e cada
 *   recusa deixaria um órfão em `public/`.
 * - Quem tirou a foto ou um admin apaga. A foto é prova do estado do
 *   aparelho; apagar a de outra pessoa é decisão de admin.
 */

export const pastaPublica = path.resolve(__dirname, "..", "..", "..", "public");

export const caminhoDaFoto = (fileName: string): string =>
  path.resolve(pastaPublica, path.basename(fileName));

export const urlDaFoto = (fileName: string): string | null =>
  process.env.BACKEND_URL ? `${process.env.BACKEND_URL}/public/${path.basename(fileName)}` : null;

const apagarArquivo = (fileName: string) => {
  try {
    const caminho = caminhoDaFoto(fileName);
    if (fs.existsSync(caminho)) fs.unlinkSync(caminho);
  } catch (err) {
    logger.warn(`[aparelho-usado] foto não apagada do disco: ${fileName}: ${err}`);
  }
};

interface NovasFotos {
  companyId: number;
  userId: number;
  deviceId: number | string;
  etapa: any;
  arquivos: Express.Multer.File[];
}

export const adicionarFotos = async ({
  companyId,
  userId,
  deviceId,
  etapa,
  arquivos
}: NovasFotos): Promise<void> => {
  if (!ehEtapa(etapa)) throw new AppError("Etapa da foto inválida.");
  const aparelho = await UsedDevice.findOne({ where: { id: deviceId, companyId } });
  if (!aparelho) throw new AppError("Aparelho não encontrado.", 404);

  const lista = arquivos || [];
  const jaTem = await UsedDevicePhoto.count({
    where: { usedDeviceId: aparelho.id, stage: etapa }
  });
  const motivo = motivoParaRecusarFoto(aparelho.status, etapa, jaTem, lista.length);
  if (motivo) throw new AppError(motivo);

  // Confere TODOS antes de gravar qualquer um: metade das fotos salva e metade
  // recusada deixaria o termo com um anexo que ninguém escolheu.
  const conferidos = lista.map(f => {
    const tipo = tipoDaImagem(f.buffer);
    if (!tipo) {
      throw new AppError(
        `"${f.originalname || "arquivo"}" não é foto JPEG ou PNG. Tire a foto pela câmera ou escolha outra imagem.`
      );
    }
    if (f.size > MAX_BYTES_DA_FOTO) {
      throw new AppError(`"${f.originalname || "arquivo"}" passa de 3 MB.`);
    }
    return { f, tipo };
  });

  const gravados: string[] = [];
  try {
    fs.mkdirSync(pastaPublica, { recursive: true });
    for (const { f, tipo } of conferidos) {
      const nome = `aparelho-${crypto.randomBytes(16).toString("hex")}.${tipo}`;
      fs.writeFileSync(caminhoDaFoto(nome), f.buffer);
      gravados.push(nome);
    }
    await UsedDevicePhoto.bulkCreate(
      gravados.map(fileName => ({
        companyId,
        usedDeviceId: aparelho.id,
        stage: etapa as EtapaDaFoto,
        fileName,
        userId
      })) as any
    );
  } catch (err) {
    gravados.forEach(apagarArquivo);
    throw err;
  }
};

export const removerFoto = async (
  deviceId: number | string,
  photoId: number | string,
  companyId: number,
  autor: { id: number; admin: boolean }
): Promise<void> => {
  const foto = await UsedDevicePhoto.findOne({
    where: { id: photoId, usedDeviceId: deviceId, companyId }
  });
  if (!foto) throw new AppError("Foto não encontrada.", 404);
  if (!autor.admin && foto.userId !== autor.id) {
    throw new AppError("Só quem tirou a foto ou um admin pode apagá-la.", 403);
  }
  await foto.destroy();
  apagarArquivo(foto.fileName);
};

/** Caminhos no disco, na ordem em que foram tiradas, para o anexo do termo. */
export const caminhosDasFotos = (aparelho: UsedDevice, etapa: EtapaDaFoto): string[] =>
  (aparelho.photos || [])
    .filter(p => p.stage === etapa)
    .sort((a, b) => a.id - b.id)
    .map(p => caminhoDaFoto(p.fileName))
    .filter(c => fs.existsSync(c));
