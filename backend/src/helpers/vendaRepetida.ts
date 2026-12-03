/*
 * Venda nova repetida por engano (2026-12-03, pedido do Fabio).
 *
 * A tela do card não limpava o campo depois do primeiro valor: o botão virava
 * "Lançar venda" com o mesmo número digitado, e o segundo clique (ou Enter)
 * segundos depois somava a mesma venda de novo. 9 cards em 7 empresas entre
 * 03/11 e 01/12, de 2 a 22 s entre os dois lançamentos (Empresa 1, Jeferson
 * Belo: R$ 799 virou R$ 1.598 e foi assim para a Meta).
 *
 * Regra: venda nova com o MESMO valor do último lançamento do card, feita há
 * menos de `JANELA_VENDA_REPETIDA_MS`, é recusada. Duas vendas iguais de verdade
 * no mesmo minuto não acontecem; quem precisar lança de novo depois.
 */
export const JANELA_VENDA_REPETIDA_MS = 2 * 60 * 1000;

const centavos = (v: number): number => Math.round(v * 100) / 100;

export const ehVendaRepetida = (
  ultimo: { value: number | string | null; previousValue: number | string | null; createdAt: Date | string } | null,
  digitado: number,
  agora: number = Date.now()
): boolean => {
  if (!ultimo || !(digitado > 0)) return false;
  const valorDoUltimo = centavos((Number(ultimo.value) || 0) - (Number(ultimo.previousValue) || 0));
  if (valorDoUltimo !== centavos(digitado)) return false;
  const passou = agora - new Date(ultimo.createdAt).getTime();
  return passou >= 0 && passou < JANELA_VENDA_REPETIDA_MS;
};
