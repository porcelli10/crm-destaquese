import axios from "axios";

import MaposIntegration from "../../models/MaposIntegration";
import { logger } from "../../utils/logger";

/**
 * O cliente HTTP do InforOS (MapOS).
 *
 * ## Nao e raspagem: e a API interna do painel deles
 *
 * O InforOS nao tem API publica — mas o painel dele e uma aplicacao Vue que
 * conversa por JSON com o proprio servidor. Chamamos os MESMOS endpoints que a
 * tela deles chama, entao o que trafega e um contrato de dados e nao um HTML
 * para parsear. Muito mais estavel; ainda assim NAO documentado, e pode mudar
 * sem aviso numa atualizacao deles.
 *
 * Levantado contra a instalacao da RaphaTech em 2026-09-01:
 *
 * | | |
 * |---|---|
 * | login | `POST /index.php/mapos/verificarLogin` (form), devolve JSON + cookie `app_session` |
 * | lista | `POST /index.php/os/all` (JSON) `{page, rows}` |
 * | filtros | **so `status` funciona** — `busca`, `cliente`, `referencia` e `idOs` sao IGNORADOS |
 * | ordem | id decrescente |
 *
 * A linha dos filtros e a que mais decide o desenho: como nao da para pedir
 * "a O.S. 386", pede-se pagina a pagina ate passar do numero. Como a ordem e
 * decrescente e o cliente pergunta de uma O.S. recente, quase sempre e a
 * primeira pagina.
 */

/** Quanto tempo uma sessao e reaproveitada antes de refazer o login. */
const VALIDADE_DA_SESSAO_MS = 20 * 60 * 1000;

const TIMEOUT_MS = 20000;

/**
 * As sessoes vivas, por empresa.
 *
 * Sem este cache, cada pergunta de cliente faria um login novo — e cada login
 * grava uma linha no log de acessos DELES. Um cliente perguntando tres vezes
 * viraria tres logins no painel do lojista.
 */
const sessoes = new Map<number, { cookie: string; em: number }>();

/**
 * O endereco, sem barra no fim e sem o `/index.php/...` que o lojista cola.
 *
 * Ele copia da barra do navegador, e o que vem de la e a URL de uma TELA
 * (`.../index.php/mapos/login`). Guardar isso faria toda chamada virar
 * `.../index.php/mapos/login/index.php/os/all`, que responde 404 — e a tela
 * diria "endereco errado" para um endereco certo.
 */
export const normalizarBaseUrl = (valor: string): string => {
  let url = (valor || "").trim();

  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

  return url.replace(/\/index\.php.*$/i, "").replace(/\/+$/, "");
};

/** O cookie de sessao que o MapOS devolve no login. */
const extrairCookie = (cabecalhos: any): string => {
  const bruto = cabecalhos?.["set-cookie"] || [];
  const linha = (Array.isArray(bruto) ? bruto : [bruto]).find((c: string) =>
    /app_session=/.test(c || "")
  );

  if (!linha) return "";

  return String(linha).split(";")[0];
};

/**
 * Faz login e devolve o cookie.
 *
 * Lanca com o motivo em portugues: quem chama e o servico que responde ao
 * agente de IA, e "Request failed with status code 500" nao diz a ninguem o
 * que fazer.
 */
export const login = async (
  integracao: MaposIntegration
): Promise<string> => {
  const base = normalizarBaseUrl(integracao.baseUrl);

  const corpo = new URLSearchParams({
    email: integracao.email,
    senha: integracao.password,
    // O formulario deles manda estes cinco, preenchidos por JavaScript. Vao
    // vazios de proposito: sao o registro de auditoria do login e nao devem
    // receber um valor inventado por nos.
    ip: "",
    localizacao: "",
    cidade: "",
    estado: "",
    navegador: ""
  });

  const resposta = await axios.post(
    `${base}/index.php/mapos/verificarLogin`,
    corpo.toString(),
    {
      timeout: TIMEOUT_MS,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest"
      },
      // O login responde 200 com `{result:false}` quando a senha esta errada;
      // deixamos qualquer status chegar para traduzir o motivo aqui.
      validateStatus: () => true
    }
  );

  const dados = resposta.data;

  if (!dados || dados.result !== true) {
    throw new Error(
      "O InforOS recusou o login. Confira o e-mail e a senha do sistema."
    );
  }

  const cookie = extrairCookie(resposta.headers);

  if (!cookie) {
    throw new Error(
      "O InforOS aceitou o login mas nao devolveu a sessao. Confira o endereco."
    );
  }

  return cookie;
};

/** A sessao desta empresa, do cache ou de um login novo. */
const sessaoDe = async (
  integracao: MaposIntegration,
  forcarLogin = false
): Promise<string> => {
  const guardada = sessoes.get(integracao.companyId);

  if (
    !forcarLogin &&
    guardada &&
    Date.now() - guardada.em < VALIDADE_DA_SESSAO_MS
  ) {
    return guardada.cookie;
  }

  const cookie = await login(integracao);
  sessoes.set(integracao.companyId, { cookie, em: Date.now() });

  logger.info(`[mapos] empresa ${integracao.companyId} autenticada`);

  return cookie;
};

/** Esquece a sessao — usado quando ela cai no meio de uma chamada. */
export const esquecerSessao = (companyId: number): void => {
  sessoes.delete(companyId);
};

/**
 * Uma chamada JSON à API interna, com relogin automatico.
 *
 * ## Como se descobre que a sessao caiu
 *
 * O MapOS **nao responde 401**: ele devolve a PAGINA DE LOGIN, com status 200
 * e `content-type: text/html`. Tratar isso como sucesso entregaria um HTML
 * onde o codigo espera JSON, e o erro apareceria como "cannot read property
 * records of undefined" — longe da causa.
 *
 * Entao a regra e: resposta que nao for JSON = sessao caiu. Refaz o login UMA
 * vez e repete. Se cair de novo, e outro problema e o erro sobe.
 */
export const chamarJson = async (
  integracao: MaposIntegration,
  caminho: string,
  corpo?: any
): Promise<any> => {
  const base = normalizarBaseUrl(integracao.baseUrl);
  const url = `${base}/index.php/${caminho.replace(/^\/+/, "")}`;

  const tentar = async (cookie: string) =>
    axios.request({
      url,
      method: corpo === undefined ? "GET" : "POST",
      data: corpo,
      timeout: TIMEOUT_MS,
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest"
      },
      validateStatus: () => true
    });

  let resposta = await tentar(await sessaoDe(integracao));

  const ehJson = (r: any) =>
    r.status === 200 &&
    String(r.headers?.["content-type"] || "").includes("json");

  if (!ehJson(resposta)) {
    esquecerSessao(integracao.companyId);
    resposta = await tentar(await sessaoDe(integracao, true));
  }

  if (!ehJson(resposta)) {
    throw new Error(
      `O InforOS respondeu de forma inesperada em ${caminho} (status ${resposta.status}).`
    );
  }

  return resposta.data;
};
