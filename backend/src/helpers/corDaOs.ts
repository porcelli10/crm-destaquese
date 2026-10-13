/**
 * A cor da marca no PDF da O.S., escolhida pela empresa (Settings.serviceOrderColor).
 *
 * A cor vem do usuário, então ela entra em DOIS papéis com exigências opostas:
 *
 * - FUNDO da faixa do cabeçalho (sem logo): o texto por cima é branco ou tinta,
 *   o que contrastar mais. Branco cravado sobre um amarelo some.
 * - TEXTO sobre o papel branco (títulos de seção, total): uma cor clara não se
 *   lê. Ela é escurecida, no mesmo matiz, até 4,5:1 contra o branco — a régua
 *   do helpers/tagTones do frontend.
 */

export const COR_PADRAO_DA_OS = "#682EE3";

const TINTA = "#1A1A1A";

/** `#abc` ou `#aabbcc` → `#AABBCC`; qualquer outra coisa → null. */
export const normalizarCor = (valor: unknown): string | null => {
  if (typeof valor !== "string") return null;
  const v = valor.trim();
  const curta = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (curta) {
    return `#${curta[1]}${curta[1]}${curta[2]}${curta[2]}${curta[3]}${curta[3]}`.toUpperCase();
  }
  const longa = /^#?([0-9a-f]{6})$/i.exec(v);
  return longa ? `#${longa[1]}`.toUpperCase() : null;
};

const paraRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const paraHex = ([r, g, b]: [number, number, number]): string =>
  `#${[r, g, b]
    .map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();

const luminancia = (hex: string): number => {
  const [r, g, b] = paraRgb(hex).map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contraste = (a: string, b: string): number => {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
};

/** Texto que vai POR CIMA da cor: branco ou tinta, o que contrastar mais. */
export const textoSobre = (cor: string): string =>
  contraste(cor, "#FFFFFF") >= contraste(cor, TINTA) ? "#FFFFFF" : TINTA;

/** A cor como TEXTO sobre papel branco: escurecida em laço até 4,5:1. */
export const corParaTexto = (cor: string): string => {
  let atual = cor;
  const base = paraRgb(cor);
  for (let passo = 1; contraste(atual, "#FFFFFF") < 4.5 && passo <= 20; passo++) {
    const f = 1 - passo * 0.05;
    atual = paraHex([base[0] * f, base[1] * f, base[2] * f]);
  }
  return atual;
};

export interface CoresDaOs {
  /** a cor escolhida: faixa do cabeçalho e filete */
  marca: string;
  /** o texto sobre a faixa */
  sobreMarca: string;
  /** títulos e total, sobre o papel branco */
  texto: string;
}

export const coresDaOs = (valor?: unknown): CoresDaOs => {
  const marca = normalizarCor(valor) || COR_PADRAO_DA_OS;
  return { marca, sobreMarca: textoSobre(marca), texto: corParaTexto(marca) };
};
