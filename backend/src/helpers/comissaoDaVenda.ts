/*
 * As regras da comissão sobre a venda do card — sem rede, sem banco.
 *
 * Duas fontes de percentual, nesta ordem: o do ATENDENTE (`Users.commissionRate`)
 * e, na falta dele, o padrão da EMPRESA (`Settings.salesCommissionRate`).
 * Decisão do Fabio em 2026-09-18, contra "um % único" (não diria quanto cada
 * um ganhou) e contra "só por atendente" (medido no dia: nenhuma das 6 vendas
 * com valor tinha dono — daria R$ 0 em todas).
 */

/** Chave em `Settings`, por empresa: o % padrão para quem não tem o próprio. */
export const CHAVE_DO_PERCENTUAL_PADRAO = "salesCommissionRate";

/**
 * Lê um percentual digitado ou gravado. Aceita vírgula ("2,5") porque é como
 * se digita no Brasil, e recusa fora de 0–100.
 *
 * Devolve `null` para vazio ou ilegível — nunca 0: "não configurado" e "0%"
 * são respostas diferentes, e a segunda afirmaria que a venda não paga
 * comissão nenhuma.
 */
export const percentualValido = (bruto: unknown): number | null => {
  if (bruto === null || bruto === undefined) return null;
  const texto = String(bruto).trim().replace(",", ".");
  if (!texto) return null;
  const n = Number(texto);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
};

/** Se o valor é vazio (ok), ou um percentual válido (ok), ou lixo (não). */
export const percentualAceitavel = (bruto: unknown): boolean =>
  bruto === null ||
  bruto === undefined ||
  String(bruto).trim() === "" ||
  percentualValido(bruto) !== null;

/**
 * O % que vale para a venda: o do atendente vence o da empresa. `0` do
 * atendente É um percentual (ele não ganha comissão), e por isso vence o
 * padrão — só `null` cai no da empresa.
 */
export const percentualAplicavel = ({
  doAtendente,
  daEmpresa
}: {
  doAtendente: unknown;
  daEmpresa: unknown;
}): number | null => {
  const proprio = percentualValido(doAtendente);
  if (proprio !== null) return proprio;
  return percentualValido(daEmpresa);
};

/**
 * `valor × % / 100`, em centavos exatos. Sem % não há comissão (`null`);
 * com % e valor zero há uma comissão de R$ 0 — que é o que aconteceu.
 */
export const valorDaComissao = (
  valor: unknown,
  percentual: number | null
): number | null => {
  if (percentual === null) return null;
  const v = Number(valor) || 0;
  return Math.round(v * percentual) / 100;
};
