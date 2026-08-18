import axios, { AxiosInstance } from "axios";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";

/*
 * Cliente HTTP do Minha Loja Conectada.
 *
 * A API é instalada NO CLIENTE: a base é `https://{url-do-sistema}`, um
 * endereço diferente para cada loja, e não um host único da fornecedora. Por
 * isso a URL fica na credencial da empresa e não em variável de ambiente.
 *
 * ## Não existe endpoint de login
 *
 * A documentação publicada não tem rota de autenticação: o Bearer é emitido
 * pelo fornecedor e colado na tela. Não há refresh nem validade documentada —
 * se um dia ele for revogado, o sintoma é 401 na sincronização, e a tela
 * mostra o motivo em `lastError` em vez de deixar o saldo parar de atualizar
 * em silêncio.
 */

/** Máximo por página aceito pela API — está escrito na doc do endpoint. */
export const MAX_POR_PAGINA = 200;

const TIMEOUT = 30000;

export interface RespostaDeProdutos {
  itens: any[];
  /** Quantas páginas ainda existem, quando a API informa. */
  ultimaPagina: number | null;
  total: number | null;
  /** O corpo cru da primeira página, para o diagnóstico da tela. */
  bruto: any;
}

/**
 * A barra final é removida e `/api` NUNCA entra aqui.
 *
 * Quem cola a URL costuma copiar do navegador, com barra no fim e às vezes já
 * com `/api/v1` — as duas coisas produziriam `//api/v1` ou `/api/v1/api/v1`,
 * que o servidor responde com 404 e a tela leria como "token errado".
 */
export const normalizarBaseUrl = (url: string): string => {
  let base = String(url || "").trim();
  if (!base) return "";
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  return base.replace(/\/+$/, "").replace(/\/api(\/v1)?$/i, "");
};

const cliente = (baseUrl: string, token?: string | null): AxiosInstance =>
  axios.create({
    baseURL: normalizarBaseUrl(baseUrl),
    timeout: TIMEOUT,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  });

/*
 * O erro do axios é traduzido para uma frase que explica o que fazer, pela
 * mesma razão do `motivoDaFalhaNoEnvio`: "Request failed with status code
 * 401" na tela manda o lojista procurar no lugar errado.
 */
export const motivoDoErro = (err: any): string => {
  const status = err?.response?.status;

  if (status === 401 || status === 403) {
    return "O token foi recusado pelo Minha Loja Conectada. Confira se ele é o token do sistema desta loja e se continua válido.";
  }
  if (status === 404) {
    return "A URL não respondeu neste endereço. Confira o endereço do sistema (sem /api e sem barra no fim).";
  }
  if (status === 429) {
    return "O Minha Loja Conectada pediu para diminuir o ritmo (429). Tente de novo em alguns minutos.";
  }
  if (status && status >= 500) {
    return `O Minha Loja Conectada respondeu com erro ${status}. É do lado deles — tente de novo mais tarde.`;
  }
  if (err?.code === "ENOTFOUND" || err?.code === "EAI_AGAIN") {
    return "O endereço do sistema não existe ou não respondeu ao DNS.";
  }
  if (err?.code === "ECONNABORTED") {
    return "O Minha Loja Conectada demorou demais para responder.";
  }

  return err?.response?.data?.message || err?.message || "Falha desconhecida.";
};

/**
 * Versão do sistema instalado no cliente. **Não pede token** — é o único
 * endpoint aberto da API, e por isso serve para separar "o endereço está
 * errado" de "o token está errado" antes de qualquer outra coisa.
 */
export const consultarVersao = async (baseUrl: string): Promise<any> => {
  const { data } = await cliente(baseUrl).get("/api/versao");
  return data;
};

/*
 * A lista de produtos pode vir de várias formas e a doc não mostra nenhuma.
 * O Laravel (que é o que a URL `/api/v1` e o formato dos filtros sugerem)
 * pagina como `{data: [...], last_page, total}`, mas um `resource` simples
 * devolve o array puro. Aceitar as duas evita que a integração morra por uma
 * casca de paginação.
 */
const extrair = (data: any): RespostaDeProdutos => {
  if (Array.isArray(data)) {
    return { itens: data, ultimaPagina: null, total: null, bruto: data };
  }

  const itens =
    (Array.isArray(data?.data) && data.data) ||
    (Array.isArray(data?.produtos) && data.produtos) ||
    (Array.isArray(data?.data?.data) && data.data.data) ||
    (Array.isArray(data?.items) && data.items) ||
    [];

  const meta = data?.meta || data;

  return {
    itens,
    ultimaPagina: Number(meta?.last_page) || null,
    total: Number(meta?.total) || null,
    bruto: data
  };
};

interface ListarRequest {
  baseUrl: string;
  token: string;
  page?: number;
  perPage?: number;
}

export const listarProdutos = async ({
  baseUrl,
  token,
  page = 1,
  perPage = MAX_POR_PAGINA
}: ListarRequest): Promise<RespostaDeProdutos> => {
  const { data } = await cliente(baseUrl, token).get("/api/v1/produtos", {
    params: { per_page: Math.min(perPage, MAX_POR_PAGINA), page }
  });

  const resultado = extrair(data);

  logger.debug(
    `[MLC] pagina ${page}: ${resultado.itens.length} itens (total ${resultado.total ?? "?"})`
  );

  return resultado;
};

/**
 * Um produto pelo código, no endpoint de DETALHE.
 *
 * É o único lugar que devolve o saldo das outras unidades
 * (`disponivel_outras_unidades` + `disponibilidade`) — a listagem não traz, e
 * nenhum parâmetro dela destrava (testados `unidades`, `disponibilidade`,
 * `detalhado`, `with` em 2026-08-18).
 *
 * **Custa uma chamada por produto, e o teto é 60 por minuto** (`x-ratelimit-
 * limit: 60`, medido). Puxar o detalhe dos 5.059 produtos da Tupã levaria ~85
 * minutos consumindo a cota inteira — a mesma que a listagem usa. É por isso
 * que esta função é chamada **sob demanda**, uma peça de cada vez, e nunca em
 * varredura. Ver `ConsultarOutrasUnidadesService`.
 *
 * Devolve `null` quando o produto não existe lá, para quem chama distinguir
 * "não achei" de "falhou" — que pedem respostas diferentes ao cliente.
 */
export const consultarProdutoPorRef = async ({
  baseUrl,
  token,
  ref
}: {
  baseUrl: string;
  token: string;
  ref: string;
}): Promise<any | null> => {
  const { data } = await cliente(baseUrl, token).get("/api/v1/produto/", {
    params: { ref }
  });

  const produto = data?.data ?? data;

  // Array vazio, objeto vazio e `null` significam a mesma coisa aqui.
  if (!produto || (Array.isArray(produto) && !produto.length)) return null;
  if (Array.isArray(produto)) return produto[0];
  if (typeof produto === "object" && !Object.keys(produto).length) return null;

  return produto;
};

/**
 * Chamada de diagnóstico do botão "Testar": versão (sem token) e uma página
 * de UM produto (com token), devolvendo o registro cru.
 *
 * O registro cru é o ponto: a doc não tem exemplo de resposta, então é aqui
 * que se descobre como os campos realmente se chamam nesta instalação.
 */
export const testarConexao = async (
  baseUrl: string,
  token: string
): Promise<{ versao: any; amostra: any; total: number | null }> => {
  if (!normalizarBaseUrl(baseUrl)) {
    throw new AppError("Informe o endereço do sistema.");
  }

  let versao: any = null;
  try {
    versao = await consultarVersao(baseUrl);
  } catch (err: any) {
    // Versão é aberta: falhar AQUI significa endereço errado, e insistir com
    // o token depois só produziria uma segunda mensagem sobre o mesmo erro.
    throw new AppError(motivoDoErro(err));
  }

  if (!token) {
    return { versao, amostra: null, total: null };
  }

  try {
    const resposta = await listarProdutos({ baseUrl, token, perPage: 1 });
    return {
      versao,
      amostra: resposta.itens[0] || null,
      total: resposta.total
    };
  } catch (err: any) {
    throw new AppError(motivoDoErro(err));
  }
};
