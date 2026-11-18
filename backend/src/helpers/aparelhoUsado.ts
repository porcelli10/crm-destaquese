import { lerDocumento } from "./tomadorDaNota";

/*
 * Regras puras do aparelho usado (compra, custo, venda). Sem banco.
 */

const soDigitos = (v: any): string => String(v ?? "").replace(/\D/g, "");
const texto = (v: any): string => String(v ?? "").trim();

export const numero = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const centavos = (v: number): number => Math.round(v * 100) / 100;

/**
 * IMEI tem 15 dígitos e o último é dígito verificador (Luhn). A conferência é
 * AVISO, não recusa: o balcão não pode travar porque o IMEI foi lido de uma
 * etiqueta gasta — mas um dígito trocado faz a busca na venda não achar o
 * aparelho, e é isso que o aviso evita.
 */
export const imeiValido = (valor: any): boolean => {
  const d = soDigitos(valor);
  if (d.length !== 15) return false;
  let soma = 0;
  for (let i = 0; i < 15; i += 1) {
    let n = Number(d[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    soma += n;
  }
  return soma % 10 === 0;
};

/** Só dígitos quando parece IMEI; senão o texto como veio (número de série). */
export const normalizarImei = (valor: any): string | null => {
  const t = texto(valor);
  if (!t) return null;
  const d = soDigitos(t);
  return d.length >= 14 && d.length <= 16 ? d : t.toUpperCase();
};

/*
 * Tipo de aparelho (2026-11-18, pedido da Mac Fix: MacBook). O módulo nasceu
 * para celular; notebook não tem IMEI. O identificador continua morando em
 * `imei1` — é ele que a busca, a trava de duplicidade e o termo usam —, mas
 * para notebook/relógio/outro ele é o NÚMERO DE SÉRIE.
 */
export const TIPOS_DE_APARELHO = [
  { chave: "celular", rotulo: "Celular" },
  { chave: "tablet", rotulo: "Tablet" },
  { chave: "notebook", rotulo: "Notebook / MacBook" },
  { chave: "relogio", rotulo: "Relógio" },
  { chave: "outro", rotulo: "Outro" }
];

export const tipoDeAparelho = (v: any): string => {
  const t = texto(v).toLowerCase();
  return TIPOS_DE_APARELHO.some(x => x.chave === t) ? t : "celular";
};

/** Celular e tablet têm IMEI; os outros, número de série. */
export const usaImei = (tipo: any): boolean =>
  ["celular", "tablet"].includes(tipoDeAparelho(tipo));

export const rotuloDoIdentificador = (tipo: any): string =>
  usaImei(tipo) ? "IMEI" : "Número de série";

/** Ciclos de bateria (macOS mostra em Informações do Sistema). */
export const ciclosDaBateria = (v: any): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null;
};

export const ACESSORIOS_DA_COMPRA = [
  { chave: "caixa", rotulo: "Caixa" },
  { chave: "carregador", rotulo: "Carregador" },
  { chave: "nota_fiscal", rotulo: "Nota Fiscal" }
];

export const ACESSORIOS_DA_VENDA = [
  { chave: "caixa", rotulo: "Caixa" },
  { chave: "carregador", rotulo: "Carregador/Cabo" }
];

/**
 * As mesmas formas do Caixa: a venda vira receita lá, e o fechamento do caixa
 * reconhece cartão pelo texto ("Cartão de crédito") para descontar a taxa.
 */
export const FORMAS_DE_PAGAMENTO = [
  "PIX",
  "Dinheiro",
  "Cartão de débito",
  "Cartão de crédito",
  "Transferência"
];

/** Forma desconhecida vira nulo, nunca texto inventado no Caixa. */
export const formaDePagamento = (v: any): string | null => {
  const t = texto(v).toLowerCase();
  return FORMAS_DE_PAGAMENTO.find(f => f.toLowerCase() === t) || null;
};

/** Opções do bloco "Condições declaradas e verificadas" do termo de compra. */
export const CONDICOES = {
  marcasDeUso: [
    { chave: "nao", rotulo: "Não" },
    { chave: "sim", rotulo: "Sim" }
  ],
  tela: [
    { chave: "ok", rotulo: "OK" },
    { chave: "marcas", rotulo: "Marcas" },
    { chave: "trocada", rotulo: "Trocada" }
  ],
  cameras: [{ chave: "ok", rotulo: "OK" }],
  biometria: [{ chave: "ok", rotulo: "OK" }],
  // notebook
  teclado: [
    { chave: "ok", rotulo: "OK" },
    { chave: "defeito", rotulo: "Com defeito" }
  ],
  trackpad: [
    { chave: "ok", rotulo: "OK" },
    { chave: "defeito", rotulo: "Com defeito" }
  ],
  portas: [
    { chave: "ok", rotulo: "OK" },
    { chave: "defeito", rotulo: "Com defeito" }
  ]
};

const lerJson = (bruto: any, padrao: any) => {
  if (bruto === null || bruto === undefined || bruto === "") return padrao;
  if (typeof bruto !== "string") return bruto;
  try {
    return JSON.parse(bruto);
  } catch (err) {
    return padrao;
  }
};

/** Lista de chaves conhecidas, sem repetição e sem lixo. */
export const listaDeChaves = (bruto: any, permitidas: { chave: string }[]): string[] => {
  const lista = lerJson(bruto, []);
  if (!Array.isArray(lista)) return [];
  const validas = new Set(permitidas.map(p => p.chave));
  return Array.from(new Set(lista.map(String).filter(c => validas.has(c))));
};

export interface Condicoes {
  marcasDeUso: string | null;
  tela: string | null;
  cameras: string | null;
  biometria: string | null;
  teclado: string | null;
  trackpad: string | null;
  portas: string | null;
}

export const lerCondicoes = (bruto: any): Condicoes => {
  const obj = lerJson(bruto, {}) || {};
  const pega = (campo: keyof typeof CONDICOES): string | null => {
    const v = obj[campo];
    return CONDICOES[campo].some(o => o.chave === v) ? v : null;
  };
  return {
    marcasDeUso: pega("marcasDeUso"),
    tela: pega("tela"),
    cameras: pega("cameras"),
    biometria: pega("biometria"),
    teclado: pega("teclado"),
    trackpad: pega("trackpad"),
    portas: pega("portas")
  };
};

/** Saúde da bateria: 0 a 100, ou nulo quando não informada. */
export const saudeDaBateria = (v: any): number | null => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Math.round(Number(String(v).replace(",", ".")));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
};

/** Dinheiro digitado: aceita "1.000,50", "1000.5" e número. Negativo vira 0. */
export const dinheiro = (v: any): number => {
  if (typeof v === "number") return v > 0 ? centavos(v) : 0;
  const t = texto(v).replace(/[R$\s]/g, "");
  if (!t) return 0;
  // Mesma régua do `valorEmReais` do painel: ponto seguido de exatamente três
  // dígitos é milhar ("1.500" = 1500), ninguém digita dinheiro com 3 casas.
  const normal = t.includes(",")
    ? t.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(t)
    ? t.replace(/\./g, "")
    : t;
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? centavos(n) : 0;
};

/** CPF/CNPJ formatado quando válido; senão como foi digitado. */
export const documentoFormatado = (v: any): string | null => {
  const t = texto(v);
  if (!t) return null;
  const doc = lerDocumento(t);
  return doc.valido ? doc.formatado : t;
};

/**
 * Custo total do ativo = valor pago ao vendedor + tudo que foi aplicado nele.
 */
export const custoTotal = (
  precoDeCompra: any,
  custos: { totalCost: any }[] = []
): number =>
  centavos(numero(precoDeCompra) + custos.reduce((s, c) => s + numero(c.totalCost), 0));

export interface Resultado {
  receita: number;
  custo: number;
  lucro: number;
  margem: number | null;
}

/** Lucro da venda sobre o custo total. Margem é sobre a receita, em %. */
export const resultadoDaVenda = (
  precoDeVenda: any,
  precoDeCompra: any,
  custos: { totalCost: any }[] = []
): Resultado => {
  const receita = centavos(numero(precoDeVenda));
  const custo = custoTotal(precoDeCompra, custos);
  const lucro = centavos(receita - custo);
  return {
    receita,
    custo,
    lucro,
    margem: receita > 0 ? Math.round((lucro / receita) * 10000) / 100 : null
  };
};

/** "Apple iPhone 11 · 128 GB · Preto" — o rótulo curto do aparelho. */
export const rotuloDoAparelho = (a: {
  brand?: string | null;
  model?: string | null;
  capacity?: string | null;
  color?: string | null;
}): string =>
  [
    [texto(a.brand), texto(a.model)].filter(Boolean).join(" "),
    texto(a.capacity),
    texto(a.color)
  ]
    .filter(Boolean)
    .join(" · ") || "Aparelho";

export const numeroDoAparelho = (n: any): string => String(numero(n)).padStart(4, "0");
