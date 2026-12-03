/*
 * Tabela de preços de aparelhos (2026-12-03, Fast Buy Cell). Regras puras:
 * leitura da planilha da loja, nome do modelo e parcelamento.
 *
 * A planilha da Fast é uma ferramenta de venda numa aba só, com blocos
 * achados pelo TÍTULO (nunca pela posição — a loja acrescenta linha):
 *   "VALORES SEMINOVOS" | "Preço Base"  (colunas A/B)
 *   "VALORES LACRADOS"  | "Preço Base"  (colunas D/E)
 *   "Valor Aparelho na TROCA" → "Modelo" | "Valor"
 *   "Taxa" com o nº de parcelas na coluna à esquerda (fator da maquininha)
 */

export type TipoDePreco = "seminovo" | "lacrado" | "troca";

export interface LinhaDePreco {
  kind: TipoDePreco;
  model: string;
  capacity: string | null;
  color: string | null;
  price: number;
}

/** Fator da maquininha por nº de parcelas: { "1": 1, "12": 1.1223 }. */
export type TaxasDeCartao = Record<string, number>;

export interface PlanilhaLida {
  linhas: LinhaDePreco[];
  taxas: TaxasDeCartao;
  regrasTroca: string;
  /** Mensagem pronta por tipo, com {{modelo}}, {{parcela12}} e {{avista}}. */
  mensagens: { seminovo: string; lacrado: string };
}

/** O bloco do aparelho que a planilha da Fast põe entre o cabeçalho e o rodapé. */
export const BLOCO_DO_APARELHO = [
  "*📲 {{modelo}}*",
  "Parcelado em 12x de {{parcela12}}",
  "Ou com desconto à vista (pix/dinheiro): {{avista}}"
].join(String.fromCharCode(10));

const LINHA_EM_BRANCO = String.fromCharCode(10, 10);

// O toLocaleString separa "R$" com espaço não-quebrável; vai espaço comum.
const ESPACO_DURO = new RegExp(String.fromCharCode(0xa0), "g");
const dinheiroBr = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(ESPACO_DURO, " ");

/**
 * Preenche a mensagem pronta de UM aparelho. Variável sem valor fica vazia,
 * nunca com o nome da variável aparecendo para o cliente.
 */
export const mensagemPronta = (
  modelo: string,
  dados: {
    modelo: string;
    capacidade?: string | null;
    cor?: string | null;
    avista: number | null;
    parcela12: number | null;
  }
): string => {
  const valores: Record<string, string> = {
    modelo: [dados.modelo, dados.capacidade].filter(Boolean).join(" "),
    cor: dados.cor || "",
    avista: dados.avista ? dinheiroBr(dados.avista) : "",
    parcela12: dados.parcela12 ? dinheiroBr(dados.parcela12) : ""
  };
  return String(modelo || "")
    .replace(/{{\s*(\w+)\s*}}/g, (_m, k) => valores[k] ?? "")
    .trim();
};

const SEM_ACENTO = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Tira emoji, asterisco do negrito do WhatsApp e espaço sobrando. */
const limpar = (t: any): string =>
  String(t ?? "")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** "IPHONE 17 PRO MAX" → "iPhone 17 Pro Max"; "xr" → "iPhone XR". */
const nomeDoModelo = (t: string): string => {
  const palavras = t
    .split(" ")
    .filter(Boolean)
    .map(p => {
      const b = p.toLowerCase();
      if (b === "iphone") return "iPhone";
      if (/^(xr|xs|se)$/.test(b)) return b.toUpperCase();
      if (/^\d/.test(b)) return b.toUpperCase();
      return b.charAt(0).toUpperCase() + b.slice(1);
    });
  const nome = palavras.join(" ");
  return /^iphone\b/i.test(nome) ? nome : `iPhone ${nome}`;
};

/** "256gb" / "1 TB" → "256GB" / "1TB". */
const capacidade = (t: string): string | null => {
  const m = t.match(/(\d+)\s*(gb|tb)\b/i);
  return m ? `${m[1]}${m[2].toUpperCase()}` : null;
};

/**
 * "*📲 IPHONE 17 PRO MAX • 256GB — AZUL*" → modelo, capacidade e cor.
 * "13 Pro Max 128" (a tabela de troca escreve sem GB) → 128GB.
 */
export const separarModelo = (
  bruto: any,
  numeroFinalEhCapacidade = false
): { model: string; capacity: string | null; color: string | null } | null => {
  const texto = limpar(bruto);
  if (!texto) return null;

  const [parteModelo, ...resto] = texto.split(/\s*[•—–]\s*|\s+-\s+/);
  let base = parteModelo;
  let cap = capacidade(texto);
  if (cap) base = base.replace(/(\d+)\s*(gb|tb)\b/i, "").trim();

  if (!cap && numeroFinalEhCapacidade) {
    const m = base.match(/^(.*\S)\s+(\d{2,4})$/);
    if (m && Number(m[2]) >= 16) {
      base = m[1];
      cap = `${m[2]}GB`;
    }
  }

  const cor = resto
    .map(r => r.replace(/(\d+)\s*(gb|tb)\b/i, "").trim())
    .filter(Boolean)
    .join(" ");

  if (!base) return null;
  return {
    model: nomeDoModelo(base),
    capacity: cap,
    color: cor ? cor.charAt(0).toUpperCase() + cor.slice(1).toLowerCase() : null
  };
};

/** Chave de comparação: sem acento, caixa e espaço; "GB" opcional. */
export const chaveDoModelo = (
  model: any,
  capacity?: any,
  color?: any
): string =>
  [model, capacity, color]
    .map(p =>
      SEM_ACENTO(String(p ?? ""))
        .toLowerCase()
        .replace(/iphone/g, "")
        .replace(/gb\b/g, "")
        .replace(/[^a-z0-9]/g, "")
    )
    .filter(Boolean)
    .join("|");

const valor = (v: any): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const t = String(v ?? "").replace(/[^\d,.-]/g, "");
  if (!t) return 0;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : 0;
};

const normal = (v: any) => SEM_ACENTO(limpar(v)).toLowerCase();

/** Acha a célula cujo texto começa por `titulo`. */
const acharCelula = (linhas: any[][], titulo: string): [number, number] | null => {
  const alvo = normal(titulo);
  for (let i = 0; i < linhas.length; i += 1) {
    for (let j = 0; j < (linhas[i] || []).length; j += 1) {
      if (normal(linhas[i][j]).startsWith(alvo)) return [i, j];
    }
  }
  return null;
};

/** Desce a coluna a partir de `linha` até a primeira linha sem modelo. */
const lerBloco = (
  linhas: any[][],
  inicio: number,
  colModelo: number,
  colPreco: number,
  kind: TipoDePreco
): LinhaDePreco[] => {
  const saida: LinhaDePreco[] = [];
  for (let i = inicio; i < linhas.length; i += 1) {
    const l = linhas[i] || [];
    const bruto = l[colModelo];
    if (bruto === "" || bruto === null || bruto === undefined || bruto === false) break;
    const partes = separarModelo(bruto, kind === "troca");
    const preco = valor(l[colPreco]);
    if (partes && preco > 0) saida.push({ kind, ...partes, price: preco });
  }
  return saida;
};

/** Lê as linhas cruas (header:1) da planilha da Fast. */
export const lerPlanilhaDeAparelhos = (linhas: any[][]): PlanilhaLida => {
  const resultado: LinhaDePreco[] = [];

  const semi = acharCelula(linhas, "valores seminovos");
  if (semi) resultado.push(...lerBloco(linhas, semi[0] + 1, semi[1], semi[1] + 1, "seminovo"));

  const lacr = acharCelula(linhas, "valores lacrados");
  if (lacr) resultado.push(...lerBloco(linhas, lacr[0] + 1, lacr[1], lacr[1] + 1, "lacrado"));

  let regrasTroca = "";
  const troca = acharCelula(linhas, "valor aparelho na troca");
  if (troca) {
    // O cabeçalho "Modelo | Valor" vem logo abaixo do título.
    let inicio = troca[0] + 1;
    if (normal((linhas[inicio] || [])[troca[1]]).startsWith("modelo")) inicio += 1;
    resultado.push(...lerBloco(linhas, inicio, troca[1], troca[1] + 1, "troca"));

    // As regras são o texto solto ao lado da tabela de troca.
    const notas: string[] = [];
    for (let i = troca[0]; i < Math.min(linhas.length, troca[0] + 8); i += 1) {
      const t = limpar((linhas[i] || [])[troca[1] + 2]);
      if (t.length > 25) notas.push(t);
    }
    regrasTroca = notas.join("\n");
  }

  const taxas: TaxasDeCartao = {};
  const taxa = acharCelula(linhas, "taxa");
  if (taxa && taxa[1] > 0) {
    for (let i = taxa[0] + 1; i < linhas.length; i += 1) {
      const n = Number((linhas[i] || [])[taxa[1] - 1]);
      const f = Number((linhas[i] || [])[taxa[1]]);
      if (!Number.isInteger(n) || n < 1 || n > 24 || !(f >= 1 && f < 3)) break;
      taxas[String(n)] = f;
    }
  }

  // Mensagem pronta: o cabeçalho fica na célula abaixo de "Modelo SEMINOVO"
  // (e LACRADO) e o rodapé logo abaixo dele; o bloco do aparelho vai no meio.
  const mensagem = (titulo: string): string => {
    const c = acharCelula(linhas, titulo);
    if (!c) return "";
    const cab = String((linhas[c[0] + 1] || [])[c[1]] ?? "").trim();
    const rod = String((linhas[c[0] + 2] || [])[c[1]] ?? "").trim();
    if (!cab && !rod) return "";
    return [cab, BLOCO_DO_APARELHO, rod].filter(Boolean).join(LINHA_EM_BRANCO);
  };

  return {
    linhas: resultado,
    taxas,
    regrasTroca,
    mensagens: { seminovo: mensagem("modelo seminovo"), lacrado: mensagem("modelo lacrado") }
  };
};

/** Confere e normaliza as taxas vindas da tela. */
export const taxasValidas = (entrada: any): TaxasDeCartao => {
  const saida: TaxasDeCartao = {};
  if (!entrada || typeof entrada !== "object") return saida;
  Object.entries(entrada).forEach(([k, v]) => {
    const n = Number(k);
    const f = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= 24 && f >= 1 && f < 3) {
      saida[String(n)] = Math.round(f * 10000) / 10000;
    }
  });
  return saida;
};

const centavos = (v: number) => Math.round(v * 100) / 100;

/** Preço à vista → [{ parcelas, valor da parcela, total }] pela tabela. */
export const parcelamento = (
  preco: number,
  taxas: TaxasDeCartao
): { parcelas: number; parcela: number; total: number }[] =>
  Object.keys(taxas)
    .map(Number)
    .sort((a, b) => a - b)
    .map(n => {
      const total = centavos(preco * taxas[String(n)]);
      return { parcelas: n, parcela: centavos(total / n), total };
    });
