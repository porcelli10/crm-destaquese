/**
 * Converte a duração de um token (`"8h"`, `"30d"`, `"45m"`) em milissegundos.
 *
 * Existe para o cookie do refresh token poder ter `maxAge` sem que a validade
 * fique escrita em dois lugares: o JWT vence por `authConfig.refreshExpiresIn`
 * e o cookie some por este número. Dois valores digitados à mão divergiriam, e
 * a divergência apareceria do pior jeito — cookie vivo com JWT vencido devolve
 * `ERR_SESSION_EXPIRED` e desloga; JWT vivo com cookie morto também desloga,
 * porque o cookie é o único portador do refresh.
 *
 * **String PRECISA de unidade**, e isso não é rigor à toa. O `jsonwebtoken`
 * interpreta `"900"` como 900 MILISSEGUNDOS (é o `ms()` por baixo) e o número
 * `900` como 900 SEGUNDOS — a mesma grafia querendo dizer coisas mil vezes
 * diferentes. Recusando a string sem unidade, não há como as duas leituras
 * discordarem: o que passa aqui quer dizer o mesmo dos dois lados.
 *
 * Número entra como SEGUNDOS, que é o que o `jsonwebtoken` faz com número.
 *
 * Devolve `null` para o que não souber ler — quem chama decide o que fazer com
 * isso, em vez de receber um zero que parece uma duração.
 */
const MS_POR_UNIDADE: { [unidade: string]: number } = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000
};

export const duracaoParaMs = (valor: string | number): number | null => {
  if (typeof valor === "number") {
    if (!Number.isFinite(valor) || valor <= 0) return null;
    return Math.round(valor * 1000);
  }

  if (typeof valor !== "string") return null;

  const casou = /^\s*(\d+)\s*([smhd])\s*$/i.exec(valor);
  if (!casou) return null;

  const quantidade = Number(casou[1]);
  if (!quantidade) return null;

  return quantidade * MS_POR_UNIDADE[casou[2].toLowerCase()];
};

export default duracaoParaMs;
