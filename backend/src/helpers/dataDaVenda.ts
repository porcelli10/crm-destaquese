/**
 * Data informada para o valor/venda. Aceita "AAAA-MM-DD" (meio-dia do Brasil,
 * para o dia civil não escorregar com o fuso) ou ISO completo. Vazio, inválida
 * ou no futuro => agora.
 */
export const dataDaVenda = (entrada?: string | null, agora = new Date()): Date => {
  if (!entrada) return agora;
  const txt = String(entrada).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(txt)
    ? new Date(`${txt}T12:00:00-03:00`)
    : new Date(txt);
  if (isNaN(d.getTime()) || d.getTime() > agora.getTime()) return agora;
  return d;
};
