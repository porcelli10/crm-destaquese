import { Sequelize } from "sequelize";

/**
 * Busca que ignora acento nos DOIS sentidos: "camera" acha "CÂMERA" e "câmera"
 * acha "CAMERA".
 *
 * ## Por que isso importa aqui
 *
 * Quem digita é o cliente pelo WhatsApp, e ele não acentua. Quem cadastrou o
 * produto acentuou às vezes. Medido no catálogo da Tupã em 2026-08-17: dos 95
 * produtos que falam de "botão", **81 estão escritos "BOTAO"** e 14 com til —
 * a mesma peça, na mesma loja, das duas formas. Com a busca sensível a acento,
 * qualquer uma das grafias esconde a outra, e o agente responde "não temos"
 * para peça que está na prateleira.
 *
 * ## Por que `translate` e não a extensão `unaccent`
 *
 * `unaccent` é mais completa, e o Postgres desta VPS até a tem disponível. Mas
 * ela precisa de `CREATE EXTENSION`, que entraria como migration — e o
 * `docker-entrypoint.sh` **engole erro de migration de propósito** (segue com
 * "a aplicação continuará funcionando"). Num ambiente onde o `CREATE EXTENSION`
 * falhasse por permissão, o backend subiria normalmente e **toda** consulta do
 * agente passaria a dar 500 com "function unaccent does not exist" — falha
 * longe da causa, que é o tipo de defeito que este projeto já pagou caro.
 *
 * `translate` é função nativa: não tem como faltar, não precisa de migration e
 * não precisa de superusuário. O preço é manter o mapa abaixo, que cobre o
 * português inteiro (e de quebra o `ñ`).
 *
 * ## Os dois lados normalizam pelo MESMO mapa
 *
 * A coluna é normalizada no banco e o termo digitado é normalizado aqui. Se as
 * duas normalizações divergirem, a busca falha exatamente nos caracteres em
 * que discordarem — e ninguém vai desconfiar disso olhando o resultado. Por
 * isso o mapa é um só, exportado, e os dois caminhos saem daqui.
 */

/** Caracteres acentuados, em minúsculo. */
export const ACENTOS_DE = "áàâãäéèêëíìîïóòôõöúùûüçñ";

/** O que cada um vira. Tem de ter o MESMO comprimento de ACENTOS_DE. */
export const ACENTOS_PARA = "aaaaaeeeeiiiiooooouuuucn";

/** Minúsculas e sem acento — a forma em que as comparações acontecem. */
export const semAcento = (texto: string): string => {
  const minusculo = String(texto || "").toLowerCase();

  return minusculo
    .split("")
    .map(caractere => {
      const i = ACENTOS_DE.indexOf(caractere);
      return i === -1 ? caractere : ACENTOS_PARA[i];
    })
    .join("");
};

/**
 * A mesma normalização, do lado do banco: `translate(lower(coluna), ...)`.
 *
 * Só passe nome de coluna do próprio código — o valor entra na consulta como
 * identificador, nunca como dado vindo de fora.
 */
export const colunaSemAcento = (coluna: string): any =>
  Sequelize.fn(
    "translate",
    Sequelize.fn("lower", Sequelize.col(coluna)),
    ACENTOS_DE,
    ACENTOS_PARA
  );

/**
 * A mesma normalização em SQL cru, para quando a consulta não passa pelo
 * construtor do Sequelize (agrupamentos, CTEs).
 *
 * Recebe uma EXPRESSÃO SQL montada no código — nunca dado vindo de fora.
 * Existe para que o mapa de acentos continue tendo um dono só: uma segunda
 * lista escrita à mão divergiria em algum caractere, e a divergência
 * apareceria como uma frase que não casa com ela mesma.
 */
export const expressaoSemAcento = (expressaoSql: string): string =>
  `translate(lower(${expressaoSql}), '${ACENTOS_DE}', '${ACENTOS_PARA}')`;
