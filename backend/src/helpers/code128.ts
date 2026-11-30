/*
 * Código de barras Code 128 para o PDF da O.S. (folha única A4, 2026-11-30).
 *
 * É o mesmo algoritmo da etiqueta 40×25 mm (`frontend/src/helpers/code128.js`),
 * portado para o backend: o leitor de balcão bipa o número impresso na folha e
 * "digita" no campo Bipar da tela de O.S. Sem biblioteca nova por causa de uma
 * tabela.
 *
 * Cada símbolo tem 11 módulos, em 3 barras e 3 espaços (a tabela guarda a
 * largura de cada um, começando pela barra). O stop tem 13 módulos (4 barras).
 * O dígito verificador é (valor do start + soma de valor × posição) mod 103.
 *
 * Número com quantidade par de dígitos vai inteiro no subconjunto C (dois
 * dígitos por símbolo, barra mais curta). Número ímpar começa em B com o
 * primeiro dígito e troca para C (código 99) no resto. Texto qualquer vai em B
 * (ASCII 32 a 126). Outra coisa devolve null — quem chama não desenha a barra.
 */

// Valor 0..106 → larguras barra/espaço. 103/104/105 = start A/B/C; 106 = stop.
export const PADROES_CODE128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112"
];

const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const STOP = 106;

/** Zona de silêncio mínima de cada lado, em módulos (a norma pede 10). */
export const ZONA_DE_SILENCIO = 10;

const paresEmC = (digitos: string): number[] => {
  const valores: number[] = [];
  for (let i = 0; i < digitos.length; i += 2) {
    valores.push(Number(digitos.slice(i, i + 2)));
  }
  return valores;
};

/**
 * Os valores dos símbolos (start, dados, verificador, stop) de um texto, ou
 * null se algum caractere não cabe no Code 128 B.
 */
export const valoresCode128 = (texto: unknown): number[] | null => {
  const s = String(texto ?? "");
  if (!s) return null;

  let dados: number[];
  if (/^\d+$/.test(s) && s.length >= 2) {
    dados =
      s.length % 2 === 0
        ? [START_C, ...paresEmC(s)]
        : [START_B, s.charCodeAt(0) - 32, CODE_C, ...paresEmC(s.slice(1))];
  } else {
    dados = [START_B];
    for (const ch of s) {
      const codigo = ch.charCodeAt(0);
      if (ch.length !== 1 || codigo < 32 || codigo > 126) return null;
      dados.push(codigo - 32);
    }
  }

  // O start conta com peso 1, igual ao primeiro dado — a fórmula soma o start
  // puro e cada dado vezes a sua posição (1, 2, 3...).
  const soma = dados.reduce((acc, v, i) => acc + v * (i === 0 ? 1 : i), 0);
  return [...dados, soma % 103, STOP];
};

export interface BarrasCode128 {
  /** Cada barra preta: posição e largura em MÓDULOS (já com a zona de silêncio). */
  barras: { x: number; w: number }[];
  /** Largura total em módulos, zonas de silêncio incluídas. */
  largura: number;
  valores: number[];
}

/** As barras para desenhar, ou null quando o texto não cabe no Code 128. */
export const barrasCode128 = (texto: unknown): BarrasCode128 | null => {
  const valores = valoresCode128(texto);
  if (!valores) return null;

  const barras: { x: number; w: number }[] = [];
  let x = ZONA_DE_SILENCIO;
  valores.forEach(valor => {
    const padrao = PADROES_CODE128[valor];
    for (let i = 0; i < padrao.length; i += 1) {
      const w = Number(padrao[i]);
      if (i % 2 === 0) barras.push({ x, w });
      x += w;
    }
  });

  return { barras, largura: x + ZONA_DE_SILENCIO, valores };
};
