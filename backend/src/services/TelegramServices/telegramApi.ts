import axios from "axios";
import fs from "fs";
import path from "path";
import Whatsapp from "../../models/Whatsapp";

export const TELEGRAM_BASE = "https://api.telegram.org";

/** Tudo que o CRM precisa receber. Sem os `business_*` o Telegram Business não entrega nada. */
export const UPDATES_PERMITIDOS = [
  "message",
  "edited_message",
  "business_connection",
  "business_message",
  "edited_business_message",
  "deleted_business_messages"
];

/**
 * Erro devolvido pela Bot API. A forma `{ ok:false, error_code, description }`
 * chega no corpo de um 4xx; guardamos os dois campos para o tradutor de motivo.
 */
export class TelegramApiError extends Error {
  errorCode: number;

  description: string;

  constructor(errorCode: number, description: string) {
    super(`Telegram ${errorCode}: ${description}`);
    this.errorCode = errorCode;
    this.description = description;
  }
}

const traduzirErro = (err: any): never => {
  const data = err?.response?.data;
  if (data && data.ok === false) {
    throw new TelegramApiError(
      Number(data.error_code) || err.response.status,
      String(data.description || "erro desconhecido")
    );
  }
  throw err;
};

/** O token não pode aparecer em log: dá controle total do bot. */
export const ocultarToken = (texto: string): string =>
  texto.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot***");

export const tgCall = async <T = any>(
  token: string,
  method: string,
  params: Record<string, any> = {}
): Promise<T> => {
  try {
    const { data } = await axios.post(
      `${TELEGRAM_BASE}/bot${token}/${method}`,
      params,
      { timeout: 30000 }
    );
    return data.result as T;
  } catch (err) {
    return traduzirErro(err);
  }
};

/**
 * Envio de arquivo (multipart). Usa o FormData/Blob nativos do Node 20 — a
 * imagem é `node:20-alpine` e o projeto não tem `form-data`.
 */
export const tgUpload = async <T = any>(
  token: string,
  method: string,
  campos: Record<string, any>,
  arquivo: { campo: string; caminho: string; nome: string; mimetype: string }
): Promise<T> => {
  const G: any = globalThis;
  const form = new G.FormData();
  Object.entries(campos).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") form.append(k, String(v));
  });
  const blob = new G.Blob([fs.readFileSync(arquivo.caminho)], {
    type: arquivo.mimetype
  });
  form.append(arquivo.campo, blob, arquivo.nome);

  const resposta = await G.fetch(`${TELEGRAM_BASE}/bot${token}/${method}`, {
    method: "POST",
    body: form
  });
  const data: any = await resposta.json().catch(() => null);
  if (!data || data.ok !== true) {
    throw new TelegramApiError(
      Number(data?.error_code) || resposta.status,
      String(data?.description || "erro desconhecido")
    );
  }
  return data.result as T;
};

export const getMe = (token: string) =>
  tgCall<{ id: number; username: string; first_name: string }>(token, "getMe");

export const setWebhook = (token: string, url: string, secret: string) =>
  tgCall(token, "setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: UPDATES_PERMITIDOS,
    // O Telegram guarda o que chegou enquanto não havia webhook. Reconectar
    // não deve despejar de uma vez o que ficou para trás.
    drop_pending_updates: false
  });

export const deleteWebhook = (token: string) =>
  tgCall(token, "deleteWebhook", { drop_pending_updates: false });

export const urlDoWebhook = (whatsappId: number): string =>
  `${process.env.BACKEND_URL}/telegram/webhook/${whatsappId}`;

/** Registra (ou re-registra) o webhook da conexão. Idempotente. */
export const registrarWebhook = async (whatsapp: Whatsapp): Promise<void> => {
  if (!whatsapp.telegramBotToken || !whatsapp.telegramWebhookSecret) return;
  await setWebhook(
    whatsapp.telegramBotToken,
    urlDoWebhook(whatsapp.id),
    whatsapp.telegramWebhookSecret
  );
};

const TETO_DE_DOWNLOAD = 20 * 1024 * 1024; // limite do getFile

/**
 * Baixa um arquivo do Telegram para `destDir`. A URL de download CONTÉM o token,
 * então ela nunca é guardada nem enviada ao navegador — o CRM sempre serve a
 * cópia local. Devolve null quando o arquivo passa dos 20 MB do getFile.
 */
export const baixarArquivo = async (
  token: string,
  fileId: string,
  destDir: string,
  sufixo: string,
  extensaoPadrao: string
): Promise<{ fileName: string } | null> => {
  const info = await tgCall<{ file_path?: string; file_size?: number }>(
    token,
    "getFile",
    { file_id: fileId }
  );
  if (!info.file_path) return null;
  if (info.file_size && info.file_size > TETO_DE_DOWNLOAD) return null;

  const resposta = await axios.get(
    `${TELEGRAM_BASE}/file/bot${token}/${info.file_path}`,
    { responseType: "arraybuffer", timeout: 60000 }
  );
  const ext = path.extname(info.file_path).replace(".", "") || extensaoPadrao;
  const fileName = `${Date.now()}_${sufixo}.${ext}`;
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(path.join(destDir, fileName), Buffer.from(resposta.data));
  return { fileName };
};
