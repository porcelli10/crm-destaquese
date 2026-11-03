/*
 * O fechamento do caixa do dia (2026-11-03, pedido do Fabio): o que entrou,
 * menos o imposto, a taxa do cartão e as despesas pagas no dia, e na última
 * linha o que sobrou.
 *
 * Regras puras — o serviço só lê o banco e grava.
 */

/** Chaves em `Settings` com os percentuais padrão da empresa. */
export const CHAVE_IMPOSTO_DO_CAIXA = "cashClosingTaxRate";
export const CHAVE_TAXA_DO_CARTAO = "cashClosingCardFeeRate";

export const DIA_VALIDO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

const centavos = (v: number): number => Math.round(v * 100) / 100;

const semAcento = (t: string): string =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * A forma de pagamento é texto livre ("Cartão de crédito", "Cartão crédito",
 * "debito", "maquininha"…): conta como cartão o que fala de cartão, crédito,
 * débito ou maquininha. PIX e dinheiro não pagam taxa de cartão.
 */
export const ehCartao = (forma: string | null | undefined): boolean => {
  if (!forma) return false;
  const f = semAcento(String(forma));
  return /cart|credito|debito|maquin/.test(f);
};

/** Percentual de 0 a 100, com vírgula ou ponto. Fora disso, ou ilegível, é nulo. */
export const percentual = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
};

/** Valor em reais, não negativo. Ilegível ou negativo é nulo. */
export const reais = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return centavos(n);
};

export interface EntradaDoFechamento {
  /** o que entrou no dia (o "valor x"), já conferido por quem fecha */
  entradas: number;
  /** quanto disso foi recebido em cartão — a base da taxa do cartão */
  cartao: number;
  /** % de imposto, sobre as entradas */
  impostoPct: number;
  /** % da taxa do cartão, sobre o recebido em cartão */
  taxaCartaoPct: number;
  /** despesas pagas no dia */
  despesas: number;
}

export interface ResultadoDoFechamento extends EntradaDoFechamento {
  imposto: number;
  taxaCartao: number;
  /** a última linha: entradas − imposto − taxa do cartão − despesas */
  sobrou: number;
}

/**
 * A conta. O cartão não pode passar das entradas: a taxa seria cobrada sobre
 * dinheiro que não entrou. `sobrou` pode ser negativo — dia de despesa grande
 * é dia em que faltou, e a tela mostra em vermelho.
 */
export const calcularFechamento = (e: EntradaDoFechamento): ResultadoDoFechamento => {
  const entradas = centavos(e.entradas);
  const cartao = centavos(Math.min(e.cartao, entradas));
  const despesas = centavos(e.despesas);
  const imposto = centavos((entradas * e.impostoPct) / 100);
  const taxaCartao = centavos((cartao * e.taxaCartaoPct) / 100);
  return {
    entradas,
    cartao,
    impostoPct: e.impostoPct,
    taxaCartaoPct: e.taxaCartaoPct,
    despesas,
    imposto,
    taxaCartao,
    sobrou: centavos(entradas - imposto - taxaCartao - despesas)
  };
};

/**
 * Valida o que veio da tela e devolve a entrada pronta, ou a lista de erros —
 * todos de uma vez, senão a pessoa salva quatro vezes para achar os quatro.
 */
export const lerEntradaDoFechamento = (corpo: any): { entrada?: EntradaDoFechamento; erros: string[] } => {
  const erros: string[] = [];
  const entradas = reais(corpo?.entradas);
  const cartao = reais(corpo?.cartao ?? 0);
  const despesas = reais(corpo?.despesas ?? 0);
  const impostoPct = percentual(corpo?.impostoPct ?? 0);
  const taxaCartaoPct = percentual(corpo?.taxaCartaoPct ?? 0);

  if (entradas === null) erros.push("Informe o valor que entrou no dia.");
  if (cartao === null) erros.push("O valor recebido em cartão é inválido.");
  if (despesas === null) erros.push("O valor das despesas é inválido.");
  if (impostoPct === null) erros.push("O imposto deve ser um percentual entre 0 e 100.");
  if (taxaCartaoPct === null) erros.push("A taxa do cartão deve ser um percentual entre 0 e 100.");
  if (entradas !== null && cartao !== null && cartao > entradas) {
    erros.push("O recebido em cartão não pode ser maior que o total que entrou.");
  }

  if (erros.length) return { erros };
  return {
    entrada: {
      entradas: entradas as number,
      cartao: cartao as number,
      despesas: despesas as number,
      impostoPct: impostoPct as number,
      taxaCartaoPct: taxaCartaoPct as number
    },
    erros
  };
};
