/*
 * O TIPO do valor do negócio: mensalidade ou pagamento único (2026-10-26).
 *
 * Mora em `helpers/` como `canalDaVenda`: o controller, o serviço de lançar o
 * valor, o relatório de fechamentos e o teste usam a mesma régua sem carregar
 * o Sequelize.
 *
 * É opt-in por empresa (`Settings.salesValueKind = enabled`). Nasce desligado:
 * uma loja de conserto não tem mensalidade, e perguntar "mensal ou único?" a
 * cada venda ali é ruído. Hoje só a Destaque-se liga — é a agência que precisa
 * separar, no Financeiro, o que entra na base recorrente do contrato pago de
 * uma vez.
 */

/** Chave em `Settings`, por empresa: `enabled` mostra o seletor ao lançar o valor. */
export const CHAVE_TIPO_DO_VALOR = "salesValueKind";

export const TIPOS_DO_VALOR = ["monthly", "one_time"] as const;

export type TipoDoValor = typeof TIPOS_DO_VALOR[number];

export const ehTipoDoValor = (valor: unknown): valor is TipoDoValor =>
  typeof valor === "string" && (TIPOS_DO_VALOR as readonly string[]).includes(valor);

/**
 * Normaliza o que chega do corpo da requisição: um tipo válido, `null` para
 * limpar, ou `undefined` quando o campo não veio (e aí nada é tocado — a aba
 * com bundle antigo manda o valor sem o tipo, e não pode apagar o que já
 * estava gravado).
 */
export const tipoDoValorDoCorpo = (bruto: unknown): TipoDoValor | null | undefined => {
  if (bruto === undefined) return undefined;
  if (bruto === null || bruto === "") return null;
  return ehTipoDoValor(bruto) ? bruto : undefined;
};

export const ROTULO_DO_TIPO: Record<TipoDoValor, string> = {
  monthly: "Mensalidade",
  one_time: "Pagamento único"
};
