/**
 * Leitura do que chega do Messenger. Função pura, sem rede nem banco.
 */

export interface ConteudoDoMessenger {
  body: string;
  /** Anexo para baixar (URL assinada do CDN da Meta). */
  media?: { mediaType: string; url: string };
}

const tipoDoAnexo = (tipo: string): string => {
  switch (tipo) {
    case "image":
    case "sticker":
      return "image";
    case "video":
      return "video";
    case "audio":
      return "audio";
    default:
      return "application";
  }
};

/**
 * Corpo e anexo de uma mensagem do Messenger.
 *
 * Localização chega como anexo `location` com as coordenadas em
 * `payload.coordinates`; vira a mesma URL que os outros canais gravam, a que a
 * tela reconhece como card de mapa. Anexo `fallback` (link compartilhado) vira
 * o título e a URL, em vez de balão vazio.
 */
export const lerMensagemDoMessenger = (msg: any): ConteudoDoMessenger => {
  const texto: string = msg?.text || "";
  const anexo = Array.isArray(msg?.attachments) ? msg.attachments[0] : null;

  if (!anexo) return { body: texto };

  if (anexo.type === "location") {
    const c = anexo.payload?.coordinates;
    if (c && c.lat !== undefined && c.long !== undefined) {
      return { body: `https://maps.google.com/maps?q=${c.lat},${c.long}` };
    }
    return { body: texto };
  }

  if (anexo.type === "fallback") {
    const partes = [texto, anexo.title, anexo.url || anexo.payload?.url].filter(
      Boolean
    );
    return { body: partes.join("\n") };
  }

  const url: string | undefined = anexo.payload?.url;
  if (url) {
    return {
      body: texto,
      media: { mediaType: tipoDoAnexo(anexo.type), url }
    };
  }

  return { body: texto };
};

