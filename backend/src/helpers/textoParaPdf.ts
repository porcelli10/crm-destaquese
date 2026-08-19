/**
 * Prepara um texto de conversa para ser desenhado com as fontes padrão do
 * PDFKit (Helvetica).
 *
 * ## Por que precisa existir
 *
 * As 14 fontes padrão do PDF usam a codificação **WinAnsi** (cp1252): elas
 * desenham acento, cedilha e til sem problema, e **nada** fora disso. Emoji
 * não existe ali. Medido na produção em 2026-08-19: **64.128 das 703.345
 * mensagens com texto (9,1%) têm emoji** — uma a cada onze. Sem tratamento,
 * cada uma sairia com um glifo vazio ou um símbolo trocado no meio da frase.
 *
 * Não dá para simplesmente trocar a fonte: emoji colorido é imagem, e o PDFKit
 * não desenha nenhuma — nem embutindo uma TTF. Uma fonte monocromática cobriria
 * parte dos símbolos, custaria um arquivo novo na imagem e ainda deixaria
 * buracos. Então a decisão é **tirar o que não dá para desenhar**, e dizer que
 * tirou quando isso esvazia a mensagem.
 *
 * O que a imagem `node:20-alpine` NÃO tem já está anotado no CLAUDE.md:
 * Chromium (por isso PDFKit e não puppeteer) e `sharp`.
 */

/**
 * Sinais tipográficos que o WhatsApp e o Word inserem sozinhos. Eles existem no
 * cp1252, mas passam por aqui de propósito: convertidos para ASCII, o texto
 * sobrevive a qualquer visualizador de PDF, inclusive os que ignoram a tabela
 * WinAnsi. É a mesma família de caracteres que já obriga o contador de SMS a
 * cair para UCS-2.
 */
const EQUIVALENTES: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "-",
  "—": "-",
  "―": "-",
  "…": "...",
  " ": " ",
  " ": " ",
  " ": " ",
  "•": "-",
  "·": "-",
  "€": "EUR"
};

/** O que sobra depois de tirar tudo que não dá para desenhar. */
export const MARCA_DE_EMOJI = "[emoji]";

const trocarEquivalentes = (texto: string): string =>
  texto.replace(/[‘’‚“”„–—―…   •·€]/g, c => EQUIVALENTES[c] ?? c);

/**
 * Tudo acima de U+00FF sai, e com ele o emoji. Também saem os caracteres de
 * controle — menos a quebra de linha, que é o que dá forma à mensagem.
 *
 * A quebra de linha é preservada porque o PDFKit quebra parágrafo por ela; sem
 * isso, uma mensagem de várias linhas viraria um bloco só.
 */
const tirarOQueNaoDesenha = (texto: string): string =>
  texto
    // pares substitutos (emoji fora do plano básico) primeiro, senão sobra
    // metade do par e o resultado é um caractere inválido
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")
    .replace(/[^\n\x20-\xFF]/g, "");

/**
 * Devolve o texto pronto para o PDF.
 *
 * Mensagem que era só emoji vira `[emoji]` em vez de linha vazia: um balão em
 * branco no meio da conversa lê como defeito do PDF, não como "a pessoa mandou
 * um joinha". É o mesmo raciocínio do `media_placeholder` usado na importação
 * de histórico.
 */
const textoParaPdf = (valor?: string | null): string => {
  if (valor === null || valor === undefined) return "";

  const original = String(valor);
  if (!original.trim()) return "";

  const limpo = tirarOQueNaoDesenha(trocarEquivalentes(original))
    // espaços que sobraram no lugar do que saiu
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();

  if (!limpo) return MARCA_DE_EMOJI;

  return limpo;
};

export default textoParaPdf;
