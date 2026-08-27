import crypto from "crypto";

/**
 * O código do cupom.
 *
 * Ele é DITADO em voz alta no balcão e DIGITADO por um atendente com fila na
 * frente — não é um identificador de banco. Tudo aqui serve a isso.
 */

/**
 * Sem `O`, `0`, `I`, `1`, `L`, `S`, `5`, `U` e `V`.
 *
 * Os pares que somem numa fonte qualquer, ou ao telefone: zero e ó, um e i e
 * ele, cinco e esse, u e vê. Um alfabeto "completo" faria o atendente digitar
 * `0` onde estava `O` e o cupom válido dar recusado — com o cliente na frente,
 * e sem ninguém entender por quê.
 *
 * Sobram 23 símbolos. Com 8 posições dá 23^8 ≈ 7,8 × 10^10 combinações: numa
 * base de milhares de cupons, a chance de colisão é desprezível. Mesmo assim
 * quem GARANTE unicidade é o índice único da tabela, nunca este alfabeto —
 * gerador é probabilidade, índice é garantia, e o preço de errar é um brinde
 * entregue duas vezes.
 */
const ALFABETO = "ABCDEFGHJKMNPQRTWXYZ2346789";

/** Quantos símbolos, e de quanto em quanto o hífen entra. */
const TAMANHO = 8;
const GRUPO = 4;

/**
 * Gera um código como `AB7K-M3PQ`.
 *
 * O hífen no meio não é enfeite: quebrar em grupos de quatro é o que faz a
 * pessoa conseguir ler o código de uma vez e o atendente conferir sem perder o
 * lugar. É a mesma razão de cartão e boleto serem escritos em blocos.
 *
 * `randomInt` do `crypto`, e não `Math.random`: o código vale um brinde, e um
 * gerador previsível deixaria alguém adivinhar cupom alheio. É barato — não há
 * razão para escolher o fraco.
 */
export const gerarCodigoDeCupom = (): string => {
  let bruto = "";
  for (let i = 0; i < TAMANHO; i += 1) {
    bruto += ALFABETO[crypto.randomInt(0, ALFABETO.length)];
  }
  return `${bruto.slice(0, GRUPO)}-${bruto.slice(GRUPO)}`;
};

/**
 * Como o código foi digitado → como ele está no banco.
 *
 * Aceita minúscula, espaço no meio, hífen esquecido e o hífen no lugar errado.
 * Quem digita está de pé atrás de um balcão, e recusar `ab7k m3pq` seria
 * recusar o cupom certo por causa da forma.
 *
 * **NÃO conserta caracteres ambíguos** (`0` → `O`, `1` → `I`). Seria tentador,
 * mas o alfabeto já não tem nenhum dos dois: um `0` digitado é erro de leitura
 * de outra coisa, e adivinhar qual poderia validar um cupom que não existe.
 */
export const normalizarCodigoDeCupom = (bruto: string): string => {
  const limpo = String(bruto || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  if (limpo.length !== TAMANHO) return limpo;

  return `${limpo.slice(0, GRUPO)}-${limpo.slice(GRUPO)}`;
};
