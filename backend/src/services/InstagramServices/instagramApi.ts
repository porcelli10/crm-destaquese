import axios from "axios";
import Whatsapp from "../../models/Whatsapp";

/**
 * Cliente da Instagram Messaging API (Graph API da Meta, com Facebook Login).
 *
 * O token usado é sempre o *Page access token* da Página vinculada à conta do
 * Instagram — guardado em `Whatsapp.instagramAccessToken`. A rota de envio, no
 * entanto, é a da CONTA do Instagram (`{ig-user-id}/messages`), não a da
 * Página: é a combinação que a Meta espera aqui.
 *
 * Diferenças que já custaram tempo, em relação à Cloud API do WhatsApp:
 *
 * 1. Não existe `messaging_product` no corpo — é o formato do Messenger
 *    Platform (`recipient` + `message`), não o da Cloud API.
 * 2. Mídia recebida NÃO tem media id: vem como URL pública já assinada, num
 *    CDN da Meta. Baixa-se direto (com isSafePublicUrl antes), sem passar por
 *    `/{media-id}` como no WhatsApp.
 * 3. Mídia enviada também é por URL — a Meta é quem busca o arquivo. Por isso
 *    o anexo precisa estar publicamente acessível em `${BACKEND_URL}/public/`.
 * 4. Não existe template/HSM. Fora da janela de 24h o envio simplesmente
 *    falha, e não há como iniciar conversa. Ver o comentário em
 *    SendTextMessageInstagram.
 */

const GRAPH_BASE = "https://graph.facebook.com";

export const getInstagramApiVersion = (): string =>
  process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

const buildClient = (whatsapp: Whatsapp) =>
  axios.create({
    baseURL: `${GRAPH_BASE}/${getInstagramApiVersion()}`,
    headers: {
      Authorization: `Bearer ${whatsapp.instagramAccessToken}`,
      "Content-Type": "application/json"
    },
    timeout: 30000
  });

interface SendTextParams {
  whatsapp: Whatsapp;
  /** IGSID de quem vai receber */
  to: string;
  body: string;
}

/**
 * Envia uma mensagem de texto. Retorna o message_id da Meta.
 */
export const sendInstagramText = async ({
  whatsapp,
  to,
  body
}: SendTextParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(`/${whatsapp.instagramUserId}/messages`, {
    recipient: { id: to },
    message: { text: body }
  });

  return data?.message_id;
};

interface SendAttachmentParams {
  whatsapp: Whatsapp;
  to: string;
  /** "image" | "video" | "audio" | "file" — vocabulário da Meta, não o nosso */
  type: string;
  /** URL pública; a Meta é quem baixa o arquivo */
  url: string;
}

/**
 * Envia um anexo a partir de uma URL pública. Retorna o message_id.
 *
 * `is_reusable: false` de propósito: um attachment reutilizável fica guardado
 * na Meta com um id que nunca usamos, e a resposta vira mais lenta sem ganho.
 */
export const sendInstagramAttachment = async ({
  whatsapp,
  to,
  type,
  url
}: SendAttachmentParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(`/${whatsapp.instagramUserId}/messages`, {
    recipient: { id: to },
    message: {
      attachment: {
        type,
        payload: { url, is_reusable: false }
      }
    }
  });

  return data?.message_id;
};

/**
 * Converte o mimetype do arquivo no tipo de anexo aceito pela Meta.
 * O Instagram não tem "document": qualquer coisa que não seja imagem, vídeo ou
 * áudio vai como "file".
 */
export const resolveInstagramAttachmentType = (mimetype: string): string => {
  const primary = (mimetype || "").split("/")[0];
  if (primary === "image") return "image";
  if (primary === "video") return "video";
  if (primary === "audio") return "audio";
  return "file";
};

/**
 * Busca o perfil de quem mandou a mensagem. O webhook do Instagram traz só o
 * IGSID — sem isto o contato nasceria chamado por um número de 17 dígitos.
 *
 * Best-effort: `username` só vem quando a conta permite, e o campo varia com a
 * permissão concedida. Quem chama decide o fallback.
 */
export const fetchInstagramProfile = async (
  whatsapp: Whatsapp,
  igsid: string
): Promise<{ name: string | null; username: string | null; profilePic: string | null }> => {
  try {
    const client = buildClient(whatsapp);
    const { data } = await client.get(`/${igsid}`, {
      params: { fields: "name,username,profile_pic" }
    });
    return {
      name: data?.name || null,
      username: data?.username || null,
      profilePic: data?.profile_pic || null
    };
  } catch {
    return { name: null, username: null, profilePic: null };
  }
};

/**
 * Inscreve o app nos webhooks da Página vinculada. Sem isto a conexão é criada,
 * o envio funciona e NADA chega — a falha só apareceria quando um cliente
 * mandasse a primeira mensagem.
 *
 * Pedimos SÓ `messages`, que é o único campo que o handler processa. Campo
 * assinado sem tratamento correspondente não é inofensivo: cada evento vira
 * uma linha "evento não tratado" no log, e um log ruidoso é um log que ninguém
 * lê. O eco das mensagens que saem vem dentro de `messages` mesmo, com
 * `is_echo` — não precisa de `message_echoes`.
 *
 * Se um dia houver ack de entrega/leitura no Instagram, o campo a acrescentar
 * é `message_reads` (e `message_deliveries`). **Não existe `messaging_seen`** —
 * esse nome foi tentado em 2026-08-06 e a Meta recusou a inscrição inteira com
 * `#100 Param subscribed_fields[2] must be one of {...}`. A lista válida sai
 * nessa própria mensagem de erro, que é a fonte mais confiável que existe.
 */
export const subscribePageToApp = async (
  pageId: string,
  pageAccessToken: string
): Promise<void> => {
  await axios.post(
    `${GRAPH_BASE}/${getInstagramApiVersion()}/${pageId}/subscribed_apps`,
    {},
    {
      params: { subscribed_fields: "messages" },
      headers: { Authorization: `Bearer ${pageAccessToken}` },
      timeout: 30000
    }
  );
};
