import axios, { AxiosInstance } from "axios";

import { ProdutoExterno, paraNumero } from "./produtoExterno";

/*
 * Cliente HTTP da SmartPOS (https://smartpos.readme.io).
 *
 * ## Host único, credencial em DUAS partes
 *
 * Ao contrário do Minha Loja Conectada (instalado na loja, um endereço por
 * cliente), a SmartPOS é SaaS: a base é sempre `https://api.smartpos.app/v1`.
 * O que identifica a loja é a chave, e ela tem duas metades, nos cabeçalhos:
 *
 * | Cabeçalho | O que é |
 * |---|---|
 * | `X-Api-Key-Id` | o "Identificador" da chave, na tela da SmartPOS |
 * | `X-Api-Key-Secret` | o segredo, que a SmartPOS mostra UMA vez |
 *
 * A chave dá acesso total aos dados da loja lá (a doc diz isso com todas as
 * letras), então o segredo entra cifrado — ver `StockIntegrationService`.
 *
 * ## A doc publicada NÃO mostra quantidade em estoque
 *
 * Conferido em 2026-09-24: nem `GET /products` nem `GET /products/{id}` trazem
 * saldo no exemplo. Há `noStock` — que o exemplo da própria doc usa para
 * "Produto sem controle de estoque", ou seja, é "não controla", e NÃO "acabou"
 * — e há `PUT /products/stock/{id}` para ALTERAR o saldo, mas nada para lê-lo.
 *
 * Por isso a quantidade é procurada em nomes prováveis (`QUANTIDADE`), e na
 * ausência de todos volta `null`: o núcleo lê isso como "a origem não disse"
 * e não toca no saldo. O botão "Testar" devolve o registro cru — é ele que diz
 * como o campo se chama de verdade, se ele existir. Mesma lição do
 * `qtde_disponivel` do Minha Loja Conectada.
 */

export const BASE_URL = "https://api.smartpos.app/v1";

/*
 * A doc não diz o teto do `size`; o exemplo de resposta vem com `pageSize`
 * 100. Fica no número que ela mesma usa.
 */
export const POR_PAGINA = 100;

const TIMEOUT = 30000;

export interface CredencialSmartpos {
  keyId: string;
  secret: string;
}

export interface PaginaDeProdutos {
  itens: any[];
  total: number | null;
  bruto: any;
}

const cliente = ({ keyId, secret }: CredencialSmartpos): AxiosInstance =>
  axios.create({
    baseURL: BASE_URL,
    timeout: TIMEOUT,
    headers: {
      Accept: "application/json",
      "X-Api-Key-Id": keyId,
      "X-Api-Key-Secret": secret
    }
  });

/*
 * O erro volta como `{codigo, detalhe}` nos 400/401/404 (página "Erros" da
 * doc). "Request failed with status code 401" na tela mandaria o lojista
 * procurar no lugar errado.
 */
export const motivoDoErroSmartpos = (err: any): string => {
  const status = err?.response?.status;
  const detalhe = err?.response?.data?.detalhe;

  if (status === 401 || status === 403) {
    return "A SmartPOS recusou a chave. Confira o Identificador e o Segredo em Configurações › SmartPOS API — o segredo só aparece uma vez, ao criar a chave.";
  }
  if (status === 429) {
    return "A SmartPOS pediu para diminuir o ritmo (429). Tente de novo em alguns minutos.";
  }
  if (status && status >= 500) {
    return `A SmartPOS respondeu com erro ${status}. É do lado deles — tente de novo mais tarde.`;
  }
  if (err?.code === "ENOTFOUND" || err?.code === "EAI_AGAIN") {
    return "Não consegui alcançar api.smartpos.app (DNS).";
  }
  if (err?.code === "ECONNABORTED") {
    return "A SmartPOS demorou demais para responder.";
  }
  if (detalhe) return `SmartPOS: ${detalhe}`;

  return err?.message || "Falha desconhecida.";
};

export const listarProdutosSmartpos = async (
  credencial: CredencialSmartpos,
  page: number,
  size: number = POR_PAGINA
): Promise<PaginaDeProdutos> => {
  /*
   * `archived=false`: produto arquivado lá saiu do catálogo. Ele fica de fora
   * da carga, e é o núcleo (origem-snapshot) quem decide o que fazer com o
   * que não veio.
   */
  const { data } = await cliente(credencial).get("/products", {
    params: { page, size, archived: false }
  });

  const itens = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data)
    ? data
    : [];
  const total = paraNumero(data?.totalRecords);

  return { itens, total, bruto: data };
};

/* -------------------------------------------------------------------------
 * Tradução do produto
 * ---------------------------------------------------------------------- */

/*
 * Nomes em que a quantidade PODERIA vir, já que a doc não mostra nenhum. A
 * ordem importa: o primeiro achado vence. Se o "Testar" revelar o nome real,
 * ele entra no topo e os outros ficam.
 */
export const QUANTIDADE = [
  "stock",
  "currentStock",
  "stockQuantity",
  "quantity",
  "stockBalance",
  "balance",
  "inventory",
  "availableStock",
  "estoque",
  "quantidade",
  "saldo"
];

const texto = (valor: any): string | null => {
  if (valor === null || valor === undefined) return null;
  const t = String(valor).trim();
  return t || null;
};

const quantidadeDe = (registro: any): number | null => {
  if (!registro || typeof registro !== "object") return null;
  for (const nome of QUANTIDADE) {
    if (!(nome in registro)) continue;
    const valor = registro[nome];
    // Às vezes saldo vem como objeto ({quantity: 3}); lê por dentro.
    if (valor && typeof valor === "object") {
      const dentro = quantidadeDe(valor);
      if (dentro !== null) return dentro;
      continue;
    }
    const n = paraNumero(valor);
    if (n !== null) return n;
  }
  return null;
};

/**
 * A quantidade do produto, ou `null` quando não há como saber.
 *
 * - `noStock: true` é "não controla estoque" (o exemplo da doc diz isso): a
 *   origem não tem número, e inventar zero tiraria a peça do agente de IA.
 * - Sem campo no produto, soma as variantes que tiverem — e só se TODAS as
 *   vivas tiverem: somar metade afirmaria um saldo menor do que o real.
 */
export const quantidadeDoProdutoSmartpos = (bruto: any): number | null => {
  if (bruto?.noStock === true) return null;

  const direta = quantidadeDe(bruto);
  if (direta !== null) return direta;

  const vivas = (Array.isArray(bruto?.variants) ? bruto.variants : []).filter(
    (v: any) => v && v.deleted !== true && v.noStock !== true
  );
  if (!vivas.length) return null;

  const saldos = vivas.map(quantidadeDe);
  if (saldos.some((s: number | null) => s === null)) return null;

  return saldos.reduce((soma: number, s: number) => soma + s, 0);
};

/**
 * O código que amarra o produto daqui ao de lá.
 *
 * `alphaCode` é o "código" que o lojista vê na SmartPOS, e é o que ele vai
 * procurar no CRM. Sem ele, o id numérico com prefixo — prefixo para não
 * colidir com o código de outra peça que por acaso seja "424797". NUNCA o
 * EAN: ele se repete entre variações e às vezes vem vazio, e trocar de chave
 * entre rodadas cadastraria a mesma peça duas vezes.
 */
export const codigoDoProdutoSmartpos = (bruto: any): string => {
  const alpha = texto(bruto?.alphaCode);
  if (alpha) return alpha;
  return bruto?.id !== undefined && bruto?.id !== null
    ? `smartpos-${bruto.id}`
    : "";
};

export const paraProdutoExternoSmartpos = (bruto: any): ProdutoExterno => ({
  codigo: codigoDoProdutoSmartpos(bruto),
  nome: texto(bruto?.name) || "",
  quantidade: quantidadeDoProdutoSmartpos(bruto),
  precoVenda: paraNumero(bruto?.sellValue),
  precoCusto: paraNumero(bruto?.costValue),
  categoria: texto(bruto?.category?.description),
  // A SmartPOS não tem marca; o fornecedor não é marca e não entra aqui.
  marca: null,
  unidade: texto(bruto?.unit?.symbol) || texto(bruto?.unit?.description),
  codigoBarras: texto(bruto?.eanCode),
  estoqueMinimo: paraNumero(bruto?.minimumStock),
  /*
   * Arquivado é "saiu do catálogo". Oculto (`isHidden`) é só não aparecer no
   * PDV, e não é motivo para tirar a peça do orçamento daqui.
   */
  ativo: bruto?.isArchived === true ? false : true
});
