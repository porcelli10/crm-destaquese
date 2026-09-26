/**
 * Cabeçalho de MÍDIA do template: foto, vídeo ou documento no topo do balão.
 *
 * Duas coisas separadas, que confundem quem mexe nisso pela primeira vez:
 *
 * 1. **Na CRIAÇÃO** vai um `header_handle`, devolvido pela Resumable Upload API
 *    da Meta. O arquivo é **amostra** e é revisado junto com o template ("The
 *    example asset will be reviewed as part of template review").
 * 2. **No ENVIO** vai outro parâmetro, com a mídia daquele disparo (`link` ou
 *    media id). Template aprovado com cabeçalho de mídia e envio SEM esse
 *    parâmetro é recusado pela Meta — foi o motivo de o CRM não conseguir
 *    mandar template com mídia mesmo depois de a Meta aprovar.
 *
 * Aqui ficam as decisões puras (formato pelo mimetype, limites, montagem do
 * parâmetro), fora dos serviços que falam HTTP, porque é o que dá para testar
 * e é onde o erro sai caro: formato errado a Meta devolve como erro genérico de
 * `components`, e o arquivo grande demais só falha depois do upload inteiro.
 */

/** Formatos de cabeçalho de mídia aceitos pela Meta. */
export type FormatoDeMidia = "IMAGE" | "VIDEO" | "DOCUMENT";

/**
 * Tetos da Meta por tipo. O vídeo é o que mais morde: 16 MB é pouco para um
 * vídeo de apresentação, e o cliente só descobriria depois de esperar o upload.
 */
export const LIMITES_DE_TAMANHO: Record<FormatoDeMidia, number> = {
  IMAGE: 5 * 1024 * 1024,
  VIDEO: 16 * 1024 * 1024,
  DOCUMENT: 100 * 1024 * 1024
};

/** Tipos que a Meta aceita no cabeçalho, por formato. */
const MIMES: Record<FormatoDeMidia, string[]> = {
  IMAGE: ["image/jpeg", "image/png"],
  VIDEO: ["video/mp4", "video/3gpp"],
  DOCUMENT: ["application/pdf"]
};

/**
 * O formato do cabeçalho a partir do mimetype do arquivo, ou null quando a Meta
 * não aceita aquele tipo. GIF fica de fora de propósito: só existe na
 * Marketing Messages API, e oferecê-lo aqui geraria template reprovado.
 */
export const formatoDoMime = (mime?: string | null): FormatoDeMidia | null => {
  const m = String(mime || "").toLowerCase().split(";")[0].trim();
  const achado = (Object.keys(MIMES) as FormatoDeMidia[]).find((f) =>
    MIMES[f].includes(m)
  );
  return achado || null;
};

/**
 * O que impede de usar este arquivo como cabeçalho, ou "" quando está tudo
 * certo. Uma frase só, para virar mensagem de erro direto na tela.
 */
export const erroDoArquivoDeCabecalho = (arquivo?: {
  mimetype?: string;
  size?: number;
}): string => {
  if (!arquivo) return "Nenhum arquivo enviado.";
  const formato = formatoDoMime(arquivo.mimetype);
  if (!formato) {
    return "A Meta aceita JPG, PNG, MP4 ou PDF no cabeçalho do template.";
  }
  const teto = LIMITES_DE_TAMANHO[formato];
  if ((arquivo.size || 0) > teto) {
    const mb = Math.round(teto / (1024 * 1024));
    return `Arquivo maior que o limite da Meta para este tipo (${mb} MB).`;
  }
  return "";
};

/** O componente HEADER da CRIAÇÃO, com o handle da amostra. */
export const componenteDeCabecalho = (
  formato: FormatoDeMidia,
  handle: string
): Record<string, any> => ({
  type: "HEADER",
  format: formato,
  example: { header_handle: [handle] }
});

/** Nome da propriedade da mídia no ENVIO (`image`, `video`, `document`). */
const CHAVE_DE_ENVIO: Record<FormatoDeMidia, string> = {
  IMAGE: "image",
  VIDEO: "video",
  DOCUMENT: "document"
};

/**
 * O parâmetro de cabeçalho do ENVIO, ou null sem formato/URL — e null significa
 * "não mexe nos components", não "manda vazio": header vazio a Meta recusa.
 */
export const parametroDeCabecalho = (
  formato?: FormatoDeMidia | null,
  link?: string | null
): Record<string, any> | null => {
  if (!formato || !link) return null;
  const chave = CHAVE_DE_ENVIO[formato];
  return {
    type: "header",
    parameters: [{ type: chave, [chave]: { link } }]
  };
};

/** Este `components` de envio já tem cabeçalho? (não sobrescrevemos ninguém) */
export const jaTemCabecalho = (components?: any[] | null): boolean =>
  (components || []).some(
    (c) => String(c?.type || "").toLowerCase() === "header"
  );

/**
 * Injeta o cabeçalho de mídia no `components` do envio quando o template tem um
 * e o chamador não mandou o seu.
 *
 * Existe para o cabeçalho valer em TODOS os caminhos de envio (modal do
 * atendimento, campanha, automação do Kanban, régua de cobrança, API externa e
 * o follow-up do agente) sem cada um repetir a montagem — a mesma razão de
 * `EnviarTemplatePeloCanal` ser a implementação única do envio.
 */
export const comCabecalhoDeMidia = (
  components: any[] | null | undefined,
  formato?: FormatoDeMidia | null,
  link?: string | null
): any[] | undefined => {
  const atuais = components || [];
  if (jaTemCabecalho(atuais)) return components || undefined;
  const header = parametroDeCabecalho(formato, link);
  if (!header) return components || undefined;
  // O header vem PRIMEIRO, como a Meta espera.
  return [header, ...atuais];
};
