import { semAcento } from "./buscaSemAcento";

/**
 * Regras da busca de texto DENTRO de uma conversa (a lupa do chat).
 *
 * Puras de propósito: o serviço fala com o banco, e é aqui que ficam as
 * decisões que quebram em silêncio — termo curto demais, curinga do `LIKE`
 * escapando para o padrão, trecho cortado no lugar errado.
 */

/** Abaixo disto o termo casa com meia conversa e não ajuda ninguém. */
export const TAMANHO_MINIMO_DO_TERMO = 2;

/** Quantos resultados voltam. Conversa tem no máximo alguns milhares de mensagens. */
export const LIMITE_DE_RESULTADOS = 300;

/**
 * O termo como a busca o usa: sem espaço sobrando, em minúsculas e sem acento
 * — a MESMA normalização da coluna (`colunaSemAcento`), senão "reuniao" não
 * acharia "reunião". Devolve `null` quando não dá para buscar.
 */
export const termoDeBusca = (bruto: unknown): string | null => {
  const termo = semAcento(
    String(bruto ?? "")
      .replace(/\s+/g, " ")
      .trim()
  );
  return termo.length >= TAMANHO_MINIMO_DO_TERMO ? termo : null;
};

/**
 * Escapa `%`, `_` e `\` — o `LIKE` trataria os dois primeiros como curinga, e
 * quem procura "50%" ou "a_b" receberia a conversa inteira.
 */
export const escaparLike = (termo: string): string =>
  termo.replace(/[\\%_]/g, c => `\\${c}`);

/** O padrão do `LIKE`: o termo em qualquer lugar do texto. */
export const padraoDeBusca = (termo: string): string =>
  `%${escaparLike(termo)}%`;

/** O termo aparece neste texto, pela mesma normalização da busca? */
export const casaComTermo = (texto: unknown, termo: string): boolean =>
  semAcento(String(texto ?? "")).includes(termo);

/**
 * De onde sai o trecho mostrado: do corpo, ou da transcrição quando foi nela
 * que o termo casou (áudio não tem corpo). Nunca devolve texto que não contém
 * o termo — a lista diria que achou uma coisa e mostraria outra.
 */
export const textoDoAcerto = (
  corpo: unknown,
  transcricao: unknown,
  termo: string
): string => {
  if (casaComTermo(corpo, termo)) return String(corpo);
  if (casaComTermo(transcricao, termo)) return String(transcricao);
  return String(corpo ?? "");
};

/**
 * O trecho do texto em volta do primeiro acerto, para a lista de resultados.
 *
 * O texto original é cortado, não o normalizado: a pessoa lê o que foi escrito,
 * com acento e maiúscula. `semAcento` mantém o comprimento (troca um caractere
 * por outro), então o índice achado no normalizado vale no original.
 */
export const trechoDoResultado = (
  texto: unknown,
  termo: string,
  largura = 120
): string => {
  const original = String(texto ?? "").replace(/\s+/g, " ").trim();
  if (!original) return "";

  const posicao = semAcento(original).indexOf(termo);
  if (posicao === -1 || original.length <= largura) {
    return original.length > largura
      ? `${original.slice(0, largura).trimEnd()}…`
      : original;
  }

  const antes = Math.floor((largura - termo.length) / 3);
  const inicio = Math.max(0, posicao - antes);
  const fim = Math.min(original.length, inicio + largura);
  const corte = original.slice(inicio, fim).trim();

  return `${inicio > 0 ? "…" : ""}${corte}${fim < original.length ? "…" : ""}`;
};

/**
 * As palavras do termo, como a busca do WhatsApp: TODAS têm de estar na
 * mensagem, em qualquer ordem — "boleto pago" acha "pago o boleto". Palavra
 * de uma letra fica de fora (o "e" de "nota e boleto" casaria com tudo); se só
 * sobrar isso, vale o termo inteiro. O termo já vem normalizado.
 */
export const palavrasDoTermo = (termo: string): string[] => {
  const palavras = termo
    .split(" ")
    .filter(p => p.length >= TAMANHO_MINIMO_DO_TERMO)
    .slice(0, 6);
  return palavras.length ? palavras : [termo];
};
