import fs from "fs";
import path from "path";
import axios from "axios";

import Whatsapp from "../../models/Whatsapp";
import isSafePublicUrl from "../../helpers/isSafePublicUrl";
import { logger } from "../../utils/logger";
import { getChatDetails } from "./uazapiApi";

/**
 * Foto de perfil do contato no canal uazapi (2026-11-25).
 *
 * Até aqui o webhook do uazapi nunca passava foto ao CreateOrUpdateContact, e
 * todo contato desse canal aparecia com as iniciais.
 *
 * - **Cópia LOCAL em `public/`**, como no Telegram: a URL do CDN do WhatsApp
 *   (pps.whatsapp.net) expira em alguns dias, e o avatar quebraria sozinho no
 *   card de quem não voltou a escrever.
 * - **Renova a cada 7 dias**, lendo a data do próprio nome do arquivo
 *   (`uazapi-foto-<ts>.jpg`) — sem coluna nova. A troca apaga a cópia anterior.
 * - **De onde vem**: o objeto `chat` do próprio webhook (`imagePreview` /
 *   `image`), sem custar chamada; na falta dele, `POST /chat/details`.
 * - **Sem martelar a API**: contato sem foto (ou que falhou) só é perguntado
 *   de novo depois de 6 h — em memória, basta para não virar uma chamada por
 *   mensagem.
 * - **Nunca lança**: foto é enfeite, não pode custar a mensagem.
 */

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");
const PREFIXO = "uazapi-foto-";
export const RENOVAR_APOS_MS = 7 * 24 * 60 * 60 * 1000;
const ESPERA_SEM_FOTO_MS = 6 * 60 * 60 * 1000;

const ultimaTentativa = new Map<string, number>();

/** Data em que a cópia local foi feita, lida do nome; null se não é nossa. */
export const dataDaCopia = (url?: string | null): number | null => {
  const m = String(url || "").match(/uazapi-foto-(\d{10,})\.\w+$/);
  return m ? Number(m[1]) : null;
};

/** Precisa (re)buscar a foto? Sem foto, foto de outra origem ou cópia velha. */
export const precisaDeFoto = (atual?: string | null, agora = Date.now()): boolean => {
  if (!atual || /nopicture/i.test(atual)) return true;
  const data = dataDaCopia(atual);
  if (data === null) return true;
  return agora - data > RENOVAR_APOS_MS;
};

/** URL da foto no objeto `chat` do webhook, se houver. */
export const fotoDoChat = (chat: any): string =>
  String(chat?.imagePreview || chat?.image || "").trim();

const baixar = async (url: string): Promise<string | null> => {
  if (!/^https?:\/\//i.test(url) || !(await isSafePublicUrl(url))) return null;
  const { data, headers } = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 15000,
    maxContentLength: 2 * 1024 * 1024
  });
  const tipo = String(headers?.["content-type"] || "");
  if (!tipo.startsWith("image/")) return null;
  const ext = tipo.includes("png") ? "png" : "jpg";
  const fileName = `${PREFIXO}${Date.now()}.${ext}`;
  if (!fs.existsSync(publicFolder)) fs.mkdirSync(publicFolder, { recursive: true });
  fs.writeFileSync(path.join(publicFolder, fileName), Buffer.from(data));
  return fileName;
};

const apagarCopiaAntiga = (atual?: string | null): void => {
  if (dataDaCopia(atual) === null) return;
  const nome = path.basename(String(atual));
  if (!nome.startsWith(PREFIXO)) return;
  fs.promises.unlink(path.join(publicFolder, nome)).catch(() => undefined);
};

/**
 * Devolve a URL nova da foto (para o CreateOrUpdateContact) ou `undefined`
 * quando não há o que trocar — `undefined` não mexe no que está gravado.
 */
const FotoDePerfilUazapi = async ({
  whatsapp,
  number,
  atual,
  chat
}: {
  whatsapp: Whatsapp;
  number: string;
  atual?: string | null;
  chat?: any;
}): Promise<string | undefined> => {
  try {
    if (!process.env.BACKEND_URL || !precisaDeFoto(atual)) return undefined;

    const chave = `${whatsapp.id}:${number}`;
    let url = fotoDoChat(chat);
    if (!url) {
      const ultima = ultimaTentativa.get(chave) || 0;
      if (Date.now() - ultima < ESPERA_SEM_FOTO_MS) return undefined;
      ultimaTentativa.set(chave, Date.now());
      if (!whatsapp.uazapiToken) return undefined;
      const detalhes = await getChatDetails(whatsapp.uazapiToken, number);
      url = fotoDoChat(detalhes);
    }
    if (!url) return undefined;

    const fileName = await baixar(url);
    if (!fileName) return undefined;
    ultimaTentativa.delete(chave);
    apagarCopiaAntiga(atual);
    return `${process.env.BACKEND_URL}/public/${fileName}`;
  } catch (err: any) {
    logger.warn(`[uazapi-foto] ${number}: ${err?.message || err}`);
    return undefined;
  }
};

export default FotoDePerfilUazapi;
