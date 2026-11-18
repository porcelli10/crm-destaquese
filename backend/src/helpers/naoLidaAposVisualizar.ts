/**
 * "Visualizou e não respondeu": depois de quantos minutos o badge de não lida
 * volta. Chave `Settings.unreadAfterViewMinutes` por empresa.
 *
 * Ausente = 10 (o padrão pedido); "0" = desligado. Valor ilegível cai no
 * padrão — é um lembrete visual, não manda nada para ninguém.
 */
export const CHAVE_MINUTOS_NAO_LIDA = "unreadAfterViewMinutes";
export const MINUTOS_PADRAO_NAO_LIDA = 10;
export const MINUTOS_MAXIMOS_NAO_LIDA = 1440;

export const minutosParaReacender = (valor: string | null | undefined): number => {
  if (valor === null || valor === undefined || String(valor).trim() === "") {
    return MINUTOS_PADRAO_NAO_LIDA;
  }
  const n = Number(String(valor).trim());
  if (!Number.isInteger(n) || n < 0 || n > MINUTOS_MAXIMOS_NAO_LIDA) {
    return MINUTOS_PADRAO_NAO_LIDA;
  }
  return n;
};

/**
 * A expressão SQL dos minutos de cada empresa (alias `s` = a linha de
 * Settings), a mesma régua da função acima: só 1 a 4 dígitos valem, até o
 * teto; o resto é o padrão. `CAST`, nunca `::` — o `::` esbarra no `:nome`
 * das replacements do Sequelize.
 */
export const MINUTOS_SQL =
  `(CASE WHEN s.value ~ '^[0-9]{1,4}$' AND CAST(s.value AS integer) <= ${MINUTOS_MAXIMOS_NAO_LIDA} ` +
  `THEN CAST(s.value AS integer) ELSE ${MINUTOS_PADRAO_NAO_LIDA} END)`;
