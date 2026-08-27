import { logger } from "../../utils/logger";
import { normalizarProdutoExterno, ProdutoExterno } from "./produtoExterno";

/*
 * Loga no Nex web pela loja e devolve o catálogo dela, já traduzido.
 *
 * ## Por que abre um navegador, e mesmo assim não clica na tela
 *
 * O Nex tem uma API JSON de produtos, mas ela é travada por licença: um login
 * feito por HTTP cru pega um token que responde **412 "license invalidated"**
 * na leitura (medido em 2026-08-27, com token, com cookie e com os dois). O que
 * destrava é o token emitido para o NAVEGADOR — o login pela tela carrega o app
 * inteiro, com o handshake que valida a licença, e guarda um `jwt` no cookie.
 * Com esse token, a mesma API responde 200.
 *
 * Então este coletor faz o mínimo de navegador: abre, loga, pega o `jwt` — e
 * daí conversa com a API paginando produtos. NÃO depende de botão, menu ou
 * tabela da tela (que mudam a cada build do Nex); o único ponto preso à tela é
 * o formulário de login, que é simples e estável.
 *
 * Testado contra uma instalação real em 2026-08-27.
 *
 * ## Chromium do sistema, não o do Playwright
 *
 * A imagem do backend é Alpine, e o Chromium que o Playwright baixa não roda em
 * musl. Por isso `playwright-core` + o `chromium-browser` do `apk`, apontado
 * por `NEX_CHROMIUM_PATH`. O `--no-sandbox` é obrigatório rodando como root no
 * container; sem ele o Chromium nem abre.
 */

const CHROMIUM_PADRAO = "/usr/bin/chromium-browser";
const URL_LOGIN = "https://www.web.nextar.com.br/login";
const URL_APP = "https://www.web.nextar.com.br/home/products";
const API = "https://api.web.nextar.com.br/api/v1";
const POR_PAGINA = 500;
const MAX_PAGINAS = 200; // 200 x 500 = 100.000 produtos, teto de segurança

export interface ResultadoDaColeta {
  itens: ProdutoExterno[];
  /** Quantos produtos a API devolveu, antes de qualquer filtro nosso. */
  recebidos: number;
  paginas: number;
  shopcode: string;
}

/*
 * O texto de categoria/marca/unidade às vezes vem como objeto (`{description}`)
 * e às vezes como string. `String(objeto)` gravaria "[object Object]".
 */
const texto = (v: any): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    return String(v.description ?? v.name ?? v.nome ?? v.descricao ?? "").trim();
  }
  return String(v).trim();
};

/*
 * Cada produto do Nex vira uma linha com as chaves que o `normalizarProdutoExterno`
 * já reconhece — o MESMO tradutor da planilha e do Minha Loja Conectada. O mapa
 * é explícito porque `code` e `cost_price` (os nomes do Nex) não estão na lista
 * de sinônimos do CRM: sem traduzir aqui, o produto entraria sem código e sem
 * custo, em silêncio.
 */
const paraLinha = (p: any): Record<string, any> => ({
  codigo: texto(p.code),
  descricao: texto(p.description),
  quantidade: p.current_stock ?? p.stock ?? null,
  preco: p.price ?? null,
  custo: p.cost_price ?? null,
  ean: texto(p.eangtin),
  categoria: texto(p.category),
  marca: texto(p.brand),
  unidade: texto(p.unit),
  estoque_minimo: p.stockmin ?? null,
  ativo: p.active
});

interface Request {
  email: string;
  senha: string;
  /** Se já se sabe o shopcode; senão sai do próprio jwt. */
  shopcode?: string | null;
}

const coletarDoNex = async ({
  email,
  senha,
  shopcode
}: Request): Promise<ResultadoDaColeta> => {
  // `require` tardio: quem não usa a integração do Nex não carrega o Playwright
  // nem exige o Chromium instalado.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { chromium } = require("playwright-core");

  const executablePath = process.env.NEX_CHROMIUM_PATH || CHROMIUM_PADRAO;

  const navegador = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
  });

  try {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();

    await pagina.goto(URL_LOGIN, { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3500);

    await pagina
      .locator("input[name='email'], input[type='email']")
      .first()
      .fill(email);
    await pagina
      .locator("input[name='password'], input[type='password']")
      .first()
      .fill(senha);

    // Enter envia o formulário — o botão "Acessar conta" não expõe nome
    // acessível e há mais de um botão com "Acessar" na tela.
    await pagina
      .locator("input[name='password'], input[type='password']")
      .first()
      .press("Enter");

    await pagina
      .waitForURL((u: any) => !String(u).includes("/login"), { timeout: 45000 })
      .catch(() => {
        throw new Error(
          "O login no Nex não foi aceito. Confira o e-mail e a senha (e se a " +
            "conta exige código enviado por e-mail)."
        );
      });

    await pagina.goto(URL_APP, { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3000);

    const cookies = await contexto.cookies();
    const jwt = cookies.find((c: any) => c.name === "jwt")?.value;
    if (!jwt) {
      throw new Error(
        "Logou no Nex, mas não achei a sessão (cookie jwt). A tela do Nex pode " +
          "ter mudado."
      );
    }

    let loja = shopcode || "";
    if (!loja) {
      try {
        const meio = JSON.parse(
          Buffer.from(jwt.split(".")[1], "base64").toString()
        );
        loja = meio.shopcode;
      } catch {
        /* cai no erro abaixo */
      }
    }
    if (!loja) {
      throw new Error("Não consegui descobrir o shopcode do Nex.");
    }

    const chamarApi = (caminho: string) =>
      pagina.evaluate(
        async ({ url, bearer }: any) => {
          const r = await fetch(url, {
            headers: {
              Authorization: "Bearer " + bearer,
              Accept: "application/json",
              "Accept-Language": "pt-BR"
            }
          });
          let body: any = null;
          try {
            body = await r.json();
          } catch {
            /* status decide */
          }
          return { status: r.status, body };
        },
        { url: `${API}${caminho}`, bearer: jwt }
      );

    const itens: ProdutoExterno[] = [];
    let recebidos = 0;
    let paginas = 0;

    for (let pagina2 = 0; pagina2 < MAX_PAGINAS; pagina2 += 1) {
      const caminho =
        `/product/${loja}?filter=active&sort=description&direction=asc` +
        `&page=${pagina2}&size=${POR_PAGINA}`;

      const { status, body } = await chamarApi(caminho);
      paginas += 1;

      if (status !== 200) {
        throw new Error(
          `A API do Nex respondeu ${status} ao listar produtos (página ${pagina2}).`
        );
      }

      const lista: any[] = Array.isArray(body)
        ? body
        : body?.content || body?.data || [];
      if (!lista.length) break;

      recebidos += lista.length;
      lista.forEach(p => itens.push(normalizarProdutoExterno(paraLinha(p))));

      if (lista.length < POR_PAGINA) break;
    }

    logger.info(
      `[nex] loja ${loja}: ${recebidos} produtos em ${paginas} página(s)`
    );

    return { itens, recebidos, paginas, shopcode: loja };
  } finally {
    await navegador.close();
  }
};

export default coletarDoNex;
