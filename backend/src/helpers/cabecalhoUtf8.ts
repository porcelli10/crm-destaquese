/**
 * Cabeçalho HTTP com texto fora do ASCII, no formato que o ntfy lê.
 *
 * ## Por que existe
 *
 * O Node recusa qualquer caractere acima de `\xFF` num cabeçalho —
 * `Invalid character in header content ["Title"]` — ANTES de a requisição
 * sair. Foi assim que o botão "Enviar número para o celular" passou a "não
 * fazer nada" para um contato chamado `Fábio📶` (09/11/2026): o emoji do
 * nome ia no `Title`, o Node lançava, e o aviso nunca chegava ao celular.
 *
 * Acento (`á`, `ç`) passa pela validação do Node por caber em latin1 — mas sai
 * como UM byte latin1, e o ntfy lê o cabeçalho como UTF-8, trocando a letra.
 * Então a régua é: **qualquer coisa fora do ASCII imprimível é codificada**,
 * não só o que o Node recusa.
 *
 * ## O formato
 *
 * RFC 2047 (`=?UTF-8?B?<base64>?=`), que o ntfy documenta para `Title`,
 * `Message`, `Tags` e afins ("UTF-8 in headers"). Texto puro ASCII sai
 * intacto, para não mudar nada no que já funcionava.
 */
export const cabecalhoUtf8 = (valor: string): string => {
  if (!/[^\x20-\x7E]/.test(valor)) return valor;

  return `=?UTF-8?B?${Buffer.from(valor, "utf8").toString("base64")}?=`;
};

export default cabecalhoUtf8;
