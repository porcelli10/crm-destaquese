/**
 * Converte o que a pessoa digitou no campo de valor em número.
 *
 * O `Number(texto.replace(",", "."))` que havia em três telas só entendia
 * "1500,50". "1.500,00" virava NaN — gravado como R$ 0,00 — e "1.500" virava
 * 1,5. O valor do negócio alimenta metas e comissão.
 *
 *   "1.500,00" → 1500     "1500,5" → 1500.5     "1.500" → 1500
 *   "1500.5"   → 1500.5   (é como o <input type="number"> entrega)
 *
 * Ponto seguido de exatamente três dígitos é milhar: ninguém digita dinheiro
 * com três casas decimais.
 */
export const valorEmReais = (texto) => {
  let limpo = String(texto ?? "")
    .replace(/[R$\s]/g, "")
    .trim();
  if (!limpo) return 0;

  if (limpo.includes(",")) {
    limpo = limpo.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    limpo = limpo.replace(/\./g, "");
  }

  const numero = Number(limpo);
  return Number.isFinite(numero) && numero > 0 ? numero : 0;
};
