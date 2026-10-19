import path from "path";

/**
 * O que dá para encaminhar de uma mensagem, e como. Regra pura: quem fala com
 * banco, disco e canal é o `EncaminharMensagemService`.
 *
 * O encaminhamento REENVIA o conteúdo: a Cloud API não tem "encaminhar" (o
 * `context.forwarded` só existe nas mensagens que CHEGAM), então o cliente
 * recebe uma mensagem nova, sem o selo "Encaminhada" do WhatsApp.
 */

export const MAX_DESTINOS = 5;

export interface MensagemParaEncaminhar {
  body?: string | null;
  mediaType?: string | null;
  /** o valor CRU da coluna: só o nome do arquivo em `public/` */
  mediaUrl?: string | null;
  isDeleted?: boolean | null;
}

export type Plano =
  | { tipo: "texto"; corpo: string }
  | {
      tipo: "midia";
      arquivo: string;
      legenda: string;
      nomeOriginal: string;
      notaDeVoz: boolean;
    }
  | { tipo: "recusada"; motivo: string };

const EXTENSOES_DE_VOZ = [".ogg", ".oga", ".opus"];

/** O corpo é o JSON cru do cartão de contato compartilhado. */
const ehContatoCompartilhado = (corpo: string): boolean =>
  corpo.trim().startsWith("[{") &&
  (corpo.includes('"vcard"') || corpo.includes('"formatted_name"'));

/** Corpo que é só um nome de arquivo — não serve de legenda. */
const pareceNomeDeArquivo = (corpo: string): boolean =>
  /^[^\s/\\]+\.[a-z0-9]{2,5}$/i.test(corpo.trim());

export const planoDeEncaminhamento = (m: MensagemParaEncaminhar): Plano => {
  if (m.isDeleted) {
    return { tipo: "recusada", motivo: "A mensagem foi apagada." };
  }

  const corpo = String(m.body || "");
  const tipo = String(m.mediaType || "");

  if (tipo === "media_placeholder") {
    return {
      tipo: "recusada",
      motivo: "A mídia desta mensagem não foi sincronizada, então não há o que encaminhar."
    };
  }

  if (m.mediaUrl) {
    const arquivo = path.basename(String(m.mediaUrl));
    const extensao = path.extname(arquivo).toLowerCase();
    const ehAudio = tipo === "audio" || EXTENSOES_DE_VOZ.includes(extensao);

    /*
     * Áudio vai sem legenda (o WhatsApp não aceita), e corpo que é só o nome
     * do arquivo também não vira legenda — senão "IMG-2026.jpg" apareceria
     * escrito embaixo da foto encaminhada.
     */
    const legenda = ehAudio || pareceNomeDeArquivo(corpo) ? "" : corpo;

    /*
     * Documento guarda o nome que o cliente viu no corpo; é ele que aparece
     * no balão de quem recebe. Nos outros o nome do arquivo basta.
     */
    const nomeOriginal =
      tipo === "document" && pareceNomeDeArquivo(corpo) ? corpo.trim() : arquivo;

    return {
      tipo: "midia",
      arquivo,
      legenda,
      nomeOriginal,
      notaDeVoz: ehAudio && EXTENSOES_DE_VOZ.includes(extensao)
    };
  }

  if (tipo && !["conversation", "extendedTextMessage", "chat", "text"].includes(tipo) && !corpo.trim()) {
    return { tipo: "recusada", motivo: "Este tipo de mensagem não pode ser encaminhado." };
  }

  if (ehContatoCompartilhado(corpo)) {
    return {
      tipo: "recusada",
      motivo: "Contato compartilhado ainda não pode ser encaminhado."
    };
  }

  if (!corpo.trim()) {
    return { tipo: "recusada", motivo: "A mensagem está vazia." };
  }

  return { tipo: "texto", corpo };
};

/** Ids de contato únicos, inteiros positivos, no máximo `MAX_DESTINOS`. */
export const destinosValidos = (ids: unknown): number[] => {
  const lista = Array.isArray(ids) ? ids : [];
  return Array.from(
    new Set(
      lista
        .map(id => Number(id))
        .filter(id => Number.isInteger(id) && id > 0)
    )
  );
};
