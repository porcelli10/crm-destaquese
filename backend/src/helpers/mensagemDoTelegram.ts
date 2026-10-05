/**
 * Leitura do que chega do Telegram. Funções puras, sem rede nem banco.
 */

export interface MidiaDoTelegram {
  /** vocabulário do CRM: image | video | audio | application */
  mediaType: string;
  fileId: string;
  mimeType: string;
  extensao: string;
}

export interface ConteudoDoTelegram {
  body: string;
  media?: MidiaDoTelegram;
}

/**
 * O id da mensagem no Telegram é um inteiro POR CONVERSA, e `Messages.id` é
 * uma chave global em texto. Sem o bot e o chat no nome, duas conversas
 * diferentes colidiriam na mensagem 1.
 */
export const idDaMensagem = (
  botId: string | number,
  chatId: string | number,
  messageId: string | number
): string => `tg_${botId}_${chatId}_${messageId}`;

export const nomeDoContato = (from: any, chat: any): string => {
  const nome = [from?.first_name, from?.last_name].filter(Boolean).join(" ");
  const pessoa = nome || [chat?.first_name, chat?.last_name].filter(Boolean).join(" ");
  if (pessoa) return pessoa;
  const usuario = from?.username || chat?.username;
  return usuario ? `@${usuario}` : String(chat?.id ?? from?.id ?? "");
};

const tipoDoMime = (mime: string): string => {
  const p = (mime || "").split("/")[0];
  if (p === "image" || p === "video" || p === "audio") return p;
  return "application";
};

/**
 * Traduz uma mensagem do Telegram em corpo + anexo.
 *
 * Localização usa a mesma URL que os outros canais gravam: é ela que a tela
 * reconhece como card de mapa. Tipo que o CRM não sabe mostrar vira uma linha
 * dizendo o que era, em vez de um balão em branco.
 */
export const lerMensagem = (msg: any): ConteudoDoTelegram => {
  const legenda: string = msg?.caption || "";

  if (msg?.text) return { body: msg.text };

  if (Array.isArray(msg?.photo) && msg.photo.length) {
    // O Telegram manda várias resoluções; a última é a maior.
    const foto = msg.photo[msg.photo.length - 1];
    return {
      body: legenda,
      media: { mediaType: "image", fileId: foto.file_id, mimeType: "image/jpeg", extensao: "jpg" }
    };
  }

  if (msg?.voice) {
    return {
      body: legenda,
      media: { mediaType: "audio", fileId: msg.voice.file_id, mimeType: msg.voice.mime_type || "audio/ogg", extensao: "ogg" }
    };
  }

  if (msg?.audio) {
    const mime = msg.audio.mime_type || "audio/mpeg";
    return {
      body: legenda,
      media: { mediaType: "audio", fileId: msg.audio.file_id, mimeType: mime, extensao: "mp3" }
    };
  }

  if (msg?.video) {
    return {
      body: legenda,
      media: { mediaType: "video", fileId: msg.video.file_id, mimeType: msg.video.mime_type || "video/mp4", extensao: "mp4" }
    };
  }

  if (msg?.video_note) {
    return {
      body: legenda,
      media: { mediaType: "video", fileId: msg.video_note.file_id, mimeType: "video/mp4", extensao: "mp4" }
    };
  }

  if (msg?.document) {
    const mime = msg.document.mime_type || "application/octet-stream";
    const ext = (msg.document.file_name || "").split(".").pop() || "bin";
    return {
      body: legenda || msg.document.file_name || "",
      media: { mediaType: tipoDoMime(mime), fileId: msg.document.file_id, mimeType: mime, extensao: ext }
    };
  }

  if (msg?.sticker) {
    // Só o estático (webp) vira imagem; animado (tgs) e em vídeo não tocam.
    if (!msg.sticker.is_animated && !msg.sticker.is_video) {
      return {
        body: "",
        media: { mediaType: "image", fileId: msg.sticker.file_id, mimeType: "image/webp", extensao: "webp" }
      };
    }
    return { body: msg.sticker.emoji ? `Figurinha ${msg.sticker.emoji}` : "Figurinha" };
  }

  if (msg?.location) {
    const { latitude, longitude } = msg.location;
    return { body: `https://maps.google.com/maps?q=${latitude},${longitude}` };
  }

  if (msg?.venue?.location) {
    const { latitude, longitude } = msg.venue.location;
    return {
      body: `https://maps.google.com/maps?q=${latitude},${longitude}`
    };
  }

  if (msg?.contact) {
    const c = msg.contact;
    const nome = [c.first_name, c.last_name].filter(Boolean).join(" ");
    return { body: `Contato compartilhado: ${nome}${c.phone_number ? ` — ${c.phone_number}` : ""}` };
  }

  if (msg?.poll) return { body: `Enquete: ${msg.poll.question}` };

  return { body: "" };
};

/** Mensagem sem texto e sem anexo: avisa em vez de gravar um balão vazio. */
export const rotuloDeNaoSuportada = (msg: any): string => {
  const tipo = Object.keys(msg || {}).find(
    k =>
      ![
        "message_id", "from", "chat", "date", "business_connection_id",
        "sender_business_bot", "caption", "entities", "message_thread_id"
      ].includes(k)
  );
  return `Mensagem do Telegram não suportada pelo CRM${tipo ? ` (${tipo})` : ""}`;
};
