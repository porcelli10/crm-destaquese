import axios, { AxiosInstance } from "axios";
import { logger } from "../../utils/logger";

// Cliente de baixo nível da API uazapiGO (https://docs.uazapi.com).
// Servidor e admintoken são globais, vindos do ambiente:
//   UAZAPI_URL         ex.: https://destaqueseagora.uazapi.com
//   UAZAPI_ADMIN_TOKEN token de administrador (cria/lista instâncias)
// Cada instância tem seu próprio token (header "token"), guardado em
// Whatsapp.uazapiToken.

const UAZAPI_URL = (process.env.UAZAPI_URL || "").replace(/\/+$/, "");
const UAZAPI_ADMIN_TOKEN = process.env.UAZAPI_ADMIN_TOKEN || "";

export const isUazapiConfigured = (): boolean =>
  Boolean(UAZAPI_URL && UAZAPI_ADMIN_TOKEN);

export interface UazapiInstance {
  id?: string;
  token?: string;
  status?: string;
  paircode?: string;
  qrcode?: string;
  name?: string;
  owner?: string;
  profileName?: string;
  [key: string]: any;
}

export interface UazapiStatus {
  connected?: boolean;
  loggedIn?: boolean;
  jid?: string | null;
}

const api = (): AxiosInstance =>
  axios.create({
    baseURL: UAZAPI_URL,
    timeout: 45000,
    headers: { "Content-Type": "application/json" }
  });

/**
 * Cria uma nova instância no servidor uazapi (usa o admintoken).
 * Retorna o objeto com `token` (token da instância) e `instance.id`.
 */
export const createInstance = async (
  name: string
): Promise<{ token: string; instance: UazapiInstance }> => {
  const { data } = await api().post(
    "/instance/create",
    { name },
    { headers: { admintoken: UAZAPI_ADMIN_TOKEN } }
  );
  const token = data?.token || data?.instance?.token;
  return { token, instance: data?.instance || {} };
};

/**
 * Conecta a instância ao WhatsApp. Sem `phone`, retorna o QR Code
 * (instance.qrcode em base64 data-uri). Com `phone`, usa pairing code.
 */
export const connectInstance = async (
  token: string,
  phone?: string
): Promise<{
  connected: boolean;
  loggedIn: boolean;
  instance: UazapiInstance;
}> => {
  const { data } = await api().post(
    "/instance/connect",
    phone ? { phone } : {},
    { headers: { token } }
  );
  return {
    connected: Boolean(data?.connected),
    loggedIn: Boolean(data?.loggedIn),
    instance: data?.instance || {}
  };
};

/**
 * Consulta o status da instância. `status.connected && status.loggedIn`
 * indica conexão ativa; `instance.owner` traz o número conectado.
 */
export const getInstanceStatus = async (
  token: string
): Promise<{ status: UazapiStatus; instance: UazapiInstance }> => {
  const { data } = await api().get("/instance/status", { headers: { token } });
  return { status: data?.status || {}, instance: data?.instance || {} };
};

/**
 * Garante que o webhook da instância aponte para a nossa URL (idempotente):
 * se já existir um webhook com a mesma URL, não recria.
 */
export const ensureWebhook = async (
  token: string,
  url: string,
  events: string[]
): Promise<void> => {
  try {
    const { data } = await api().get("/webhook", { headers: { token } });
    const existing = Array.isArray(data) ? data : [];
    const already = existing.find((w: any) => w?.url === url);
    if (already) return;
  } catch (err) {
    logger.warn(`Uazapi ensureWebhook GET falhou, tentando criar: ${err}`);
  }

  await api().post(
    "/webhook",
    {
      url,
      events,
      enabled: true,
      action: "add",
      addUrlEvents: false,
      addUrlTypesMessages: false
    },
    { headers: { token } }
  );
};

/** Desconecta e deleta a instância no uazapi (limpeza ao remover a conexão). */
export const deleteInstance = async (token: string): Promise<void> => {
  await api().delete("/instance", { headers: { token } });
};

/** Busca informações de um grupo (nome/subject em `Name`). */
export const getGroupInfo = async (
  token: string,
  groupjid: string
): Promise<any> => {
  const { data } = await api().post(
    "/group/info",
    { groupjid },
    { headers: { token } }
  );
  return Array.isArray(data) ? data[0] : data;
};

/**
 * Pede ao uazapi a URL de download de uma mídia recebida. O webhook nem sempre
 * traz `fileURL` (na instância da Leo Cell, criada 11/09, vinha SEMPRE vazio:
 * áudio, foto, PDF e figurinha chegavam ao CRM como texto "" e o agente
 * respondia "😊" — caso 5583981072714, 16/09). Este endpoint devolve
 * `{ fileURL, mimetype }` na hora; áudio vem convertido em mp3.
 */
export const downloadMessageMedia = async (
  token: string,
  messageid: string
): Promise<{ fileURL?: string; mimetype?: string }> => {
  const { data } = await api().post(
    "/message/download",
    { id: messageid, return_base64: false },
    { headers: { token } }
  );
  return { fileURL: data?.fileURL, mimetype: data?.mimetype };
};

/** Envia uma mensagem de texto. `number` pode ser o telefone (ex.: 5511...). */
export const sendText = async (
  token: string,
  number: string,
  text: string,
  options: Record<string, any> = {}
): Promise<any> => {
  const { data } = await api().post(
    "/send/text",
    { number, text, ...options },
    { headers: { token } }
  );
  return data;
};

/** Envia um cartão de contato (POST /send/contact). `phoneNumber` só dígitos. */
export const sendContact = async (
  token: string,
  number: string,
  fullName: string,
  phoneNumber: string
): Promise<any> => {
  const { data } = await api().post(
    "/send/contact",
    { number, fullName, phoneNumber },
    { headers: { token } }
  );
  return data;
};

/**
 * Envia mídia. `type` = image|video|audio|ptt|document|sticker.
 * `file` é uma URL pública (ou base64). `docName` só para document.
 */
export const sendMedia = async (
  token: string,
  number: string,
  type: string,
  file: string,
  text = "",
  docName = ""
): Promise<any> => {
  const body: Record<string, any> = { number, type, file, text };
  if (docName) body.docName = docName;
  const { data } = await api().post("/send/media", body, {
    headers: { token }
  });
  return data;
};

/**
 * Procura uma mensagem na instância pelo id do WhatsApp (o `messageid`, que é
 * o que o CRM grava em `Messages.id`). Devolve o registro da uazapi ou null.
 * O `id` dele é `numero:messageid` — é esse que apagar/editar recebem.
 */
export const findMessage = async (
  token: string,
  messageId: string
): Promise<any | null> => {
  const { data } = await api().post(
    "/message/find",
    { id: messageId },
    { headers: { token } }
  );
  const lista = Array.isArray(data?.messages) ? data.messages : [];
  return (
    lista.find((m: any) => m?.messageid === messageId || m?.id === messageId) ||
    null
  );
};

/** Apaga para todos (o WhatsApp mostra "mensagem apagada" no aparelho do cliente). */
export const deleteMessage = async (token: string, id: string): Promise<any> => {
  const { data } = await api().post(
    "/message/delete",
    { id },
    { headers: { token } }
  );
  return data;
};

/** Edita o texto de uma mensagem enviada por nós. */
export const editMessage = async (
  token: string,
  id: string,
  text: string
): Promise<any> => {
  const { data } = await api().post(
    "/message/edit",
    { id, text },
    { headers: { token } }
  );
  return data;
};

/**
 * Detalhes de um chat — inclui a foto de perfil (`image` e `imagePreview`,
 * URLs do CDN do WhatsApp que expiram em alguns dias). `preview: true` pede a
 * versão pequena, que é a que o avatar do card usa.
 */
export const getChatDetails = async (
  token: string,
  number: string
): Promise<any> => {
  const { data } = await api().post(
    "/chat/details",
    { number, preview: true },
    { headers: { token } }
  );
  return Array.isArray(data) ? data[0] : data;
};
