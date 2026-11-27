/*
 * Tipo da O.S. (2026-11-27).
 *
 * - "assistencia": o conserto, com tudo que já existia (checklist, laudo, peça).
 * - "pelicula": só aplicação de película — a tela e o PDF escondem o que é de
 *   conserto (senha, defeito, laudo, checklist de entrada, fotos).
 *
 * O número continua sendo UM sequencial por empresa para os dois tipos: dois
 * contadores fariam duas O.S. "nº 0042" na mesma loja.
 *
 * Valor desconhecido NÃO é gravado: cai em "assistencia", que é o que toda O.S.
 * anterior a esta coluna é (a migration nasce com esse padrão).
 */
export const TIPOS_DE_OS = ["assistencia", "pelicula"] as const;
export type TipoDeOs = typeof TIPOS_DE_OS[number];

export const TIPO_PADRAO: TipoDeOs = "assistencia";

export const ehTipoDeOs = (valor: unknown): valor is TipoDeOs =>
  typeof valor === "string" && (TIPOS_DE_OS as readonly string[]).includes(valor);

export const normalizarTipoDeOs = (valor: unknown): TipoDeOs =>
  ehTipoDeOs(valor) ? valor : TIPO_PADRAO;

export const rotuloDoTipoDeOs = (valor: unknown): string =>
  normalizarTipoDeOs(valor) === "pelicula" ? "Película" : "Assistência técnica";

/** Booleano vindo do formulário/JSON: só o "verdadeiro" dito com todas as letras. */
export const paraBooleano = (valor: unknown): boolean =>
  valor === true || valor === "true" || valor === 1 || valor === "1";
