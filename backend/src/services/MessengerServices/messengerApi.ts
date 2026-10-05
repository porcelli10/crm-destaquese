import axios from "axios";
import Whatsapp from "../../models/Whatsapp";

/**
 * Cliente da Messenger Platform (Graph API do Facebook, com o token da PÁGINA).
 *
 * Não confundir com `instagramApi`: o Instagram Login usa `graph.instagram.com`
 * e um token da conta; aqui é `graph.facebook.com` e o token da Página.
 */
export const GRAPH_BASE = "https://graph.facebook.com";

export const getMessengerApiVersion = (): string =>
  process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

/**
 * Campos que o handler processa. Campo assinado sem tratamento vira ruído no
 * log, então só estes dois:
 *  - `messages`: o que o cliente escreve;
 *  - `message_echoes`: o que a Página enviou — inclusive pelo celular e pelo
 *    Meta Business Suite, que é o que pausa o agente de IA.
 */
export const CAMPOS_ASSINADOS = ["messages", "message_echoes"];

const buildClient = (whatsapp: Whatsapp) =>
  axios.create({
    baseURL: `${GRAPH_BASE}/${getMessengerApiVersion()}`,
    headers: {
      Authorization: `Bearer ${whatsapp.messengerPageToken}`,
      "Content-Type": "application/json"
    },
    timeout: 30000
  });

/** Janela de 24h fechada: código 10 com este subcódigo (ou o texto equivalente). */
const SUBCODIGO_FORA_DA_JANELA = 2018278;

export const estaForaDaJanela = (err: any): boolean => {
  const e = err?.response?.data?.error;
  if (!e) return false;
  if (Number(e.error_subcode) === SUBCODIGO_FORA_DA_JANELA) return true;
  const t = String(e.message || "").toLowerCase();
  return (
    t.includes("outside of allowed window") ||
    t.includes("outside the allowed window") ||
    t.includes("24 hour")
  );
};

/**
 * Envia a mensagem pelo caminho normal (`RESPONSE`, dentro das 24h). Fora da
 * janela, tenta UMA vez com a tag `HUMAN_AGENT`, que estende para 7 dias quando
 * uma pessoa responde. Essa tag é um recurso à parte no App Review ("Human
 * Agent"); sem ele a Meta recusa e o erro original (janela fechada) é o que
 * sobe — é a explicação certa em qualquer dos dois casos.
 */
const postarMensagem = async (
  whatsapp: Whatsapp,
  corpo: Record<string, any>
): Promise<string> => {
  const client = buildClient(whatsapp);
  try {
    const { data } = await client.post("/me/messages", {
      messaging_type: "RESPONSE",
      ...corpo
    });
    return data?.message_id;
  } catch (err: any) {
    if (!estaForaDaJanela(err)) throw err;
    try {
      const { data } = await client.post("/me/messages", {
        messaging_type: "MESSAGE_TAG",
        tag: "HUMAN_AGENT",
        ...corpo
      });
      return data?.message_id;
    } catch {
      throw err;
    }
  }
};

export const sendMessengerText = ({
  whatsapp,
  to,
  body
}: {
  whatsapp: Whatsapp;
  to: string;
  body: string;
}): Promise<string> =>
  postarMensagem(whatsapp, { recipient: { id: to }, message: { text: body } });

export const sendMessengerAttachment = ({
  whatsapp,
  to,
  type,
  url
}: {
  whatsapp: Whatsapp;
  to: string;
  /** image | video | audio | file — vocabulário da Meta */
  type: string;
  /** URL pública; a Meta é quem baixa o arquivo */
  url: string;
}): Promise<string> =>
  postarMensagem(whatsapp, {
    recipient: { id: to },
    message: { attachment: { type, payload: { url, is_reusable: false } } }
  });

export const resolveMessengerAttachmentType = (mimetype: string): string => {
  const primary = (mimetype || "").split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "file";
};

/**
 * Nome e foto de quem escreveu. O webhook traz só o PSID. Best-effort: sem a
 * permissão (ou para quem bloqueou), o contato nasce com o id.
 */
export const fetchMessengerProfile = async (
  whatsapp: Whatsapp,
  psid: string
): Promise<{ name: string | null; profilePic: string | null }> => {
  try {
    const { data } = await buildClient(whatsapp).get(`/${psid}`, {
      params: { fields: "first_name,last_name,name,profile_pic" }
    });
    const nome =
      data?.name ||
      [data?.first_name, data?.last_name].filter(Boolean).join(" ") ||
      null;
    return { name: nome, profilePic: data?.profile_pic || null };
  } catch {
    return { name: null, profilePic: null };
  }
};

/**
 * Inscreve o app nos webhooks da Página. Sem isto a conexão é criada, o envio
 * funciona e NADA chega — a falha só apareceria no primeiro cliente.
 */
export const subscribePage = async (
  pageId: string,
  pageToken: string
): Promise<void> => {
  await axios.post(
    `${GRAPH_BASE}/${getMessengerApiVersion()}/${pageId}/subscribed_apps`,
    {},
    {
      params: { subscribed_fields: CAMPOS_ASSINADOS.join(",") },
      headers: { Authorization: `Bearer ${pageToken}` },
      timeout: 30000
    }
  );
};

export const unsubscribePage = async (
  pageId: string,
  pageToken: string
): Promise<void> => {
  await axios.delete(
    `${GRAPH_BASE}/${getMessengerApiVersion()}/${pageId}/subscribed_apps`,
    {
      headers: { Authorization: `Bearer ${pageToken}` },
      timeout: 15000
    }
  );
};
