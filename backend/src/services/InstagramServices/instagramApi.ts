import axios from "axios";
import Whatsapp from "../../models/Whatsapp";

/**
 * Cliente da Instagram Messaging API (**Instagram API com Instagram Login**).
 *
 * O token é o da própria conta profissional do Instagram — guardado em
 * `Whatsapp.instagramAccessToken` —, e o host é `graph.instagram.com`, NÃO
 * `graph.facebook.com`. Não há Página do Facebook em lugar nenhum deste fluxo:
 * trocar o host de volta faz a Meta responder com erro de permissão, porque um
 * token de Instagram não é aceito na Graph do Facebook.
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
 * 5. O token EXPIRA em 60 dias. Quem renova é o InstagramTokenMonitor, no
 *    queues.ts — ver RenovarTokensInstagramService.
 */

export const GRAPH_BASE = "https://graph.instagram.com";

/**
 * Versão da Graph do Instagram. Tem variável própria de propósito: desde a
 * migração para Instagram Login as duas APIs são independentes, e subir a
 * versão do WhatsApp não deveria arrastar o Instagram junto (nem o contrário).
 */
export const getInstagramApiVersion = (): string =>
  process.env.INSTAGRAM_GRAPH_VERSION ||
  process.env.FACEBOOK_GRAPH_VERSION ||
  "v21.0";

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
 * Inscreve o app nos webhooks da própria conta do Instagram. Sem isto a conexão
 * é criada, o envio funciona e NADA chega — a falha só apareceria quando um
 * cliente mandasse a primeira mensagem.
 *
 * Com Instagram Login a inscrição é na CONTA (`/{ig-user-id}/subscribed_apps`),
 * não numa Página. Era o `pages_messaging` que faltava no fluxo antigo e travou
 * a primeira conexão real; aqui essa permissão deixou de existir.
 *
 * Pedimos SÓ `messages`, que é o único campo que o handler processa. Campo
 * assinado sem tratamento correspondente não é inofensivo: cada evento vira
 * uma linha "evento não tratado" no log, e um log ruidoso é um log que ninguém
 * lê. O eco das mensagens que saem vem dentro de `messages` mesmo, com
 * `is_echo` — não precisa de `message_echoes`.
 *
 * Se um dia houver ack de entrega/leitura, o campo a acrescentar é
 * `message_reads`. **Não existe `messaging_seen`** — esse nome foi tentado em
 * 2026-08-06 e a Meta recusou a inscrição inteira com `#100 Param
 * subscribed_fields[2] must be one of {...}`. A lista válida sai nessa própria
 * mensagem de erro, que é a fonte mais confiável que existe.
 */
export const subscribeInstagramAccount = async (
  instagramUserId: string,
  accessToken: string
): Promise<void> => {
  // Tenta sem versão e com versão. Medido em produção em 2026-08-06, um token
  // IGAA válido levou `IGApiException #100 Unsupported request` em toda chamada
  // a graph.instagram.com, inclusive nos caminhos documentados — enquanto a
  // causa (do lado da Meta) não estiver identificada, não dá para saber qual
  // forma do caminho este app aceita. O erro que sobe é o da ÚLTIMA tentativa.
  const caminhos = [
    `${GRAPH_BASE}/${instagramUserId}/subscribed_apps`,
    `${GRAPH_BASE}/${getInstagramApiVersion()}/${instagramUserId}/subscribed_apps`
  ];

  let ultimoErro: any;

  for (const url of caminhos) {
    try {
      await axios.post(
        url,
        {},
        {
          params: { subscribed_fields: "messages" },
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 30000
        }
      );
      return;
    } catch (err) {
      ultimoErro = err;
    }
  }

  throw ultimoErro;
};
