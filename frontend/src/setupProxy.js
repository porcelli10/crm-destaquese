/**
 * Proxy do servidor de desenvolvimento — só vale em `react-scripts start`.
 * Não entra no build de produção e não afeta a VPS.
 *
 * Por que existe: o backend libera uma única origem no CORS
 * (`origin: process.env.FRONTEND_URL` em backend/src/app.ts), que é o domínio
 * oficial. Rodando em http://localhost:3001, o navegador bloqueia toda chamada
 * à API — a sessão cai e o app volta pro login sem parar.
 *
 * Com o proxy, o navegador só conversa com localhost: mesma origem, CORS não
 * se aplica, e o dev server repassa a requisição para a API.
 *
 * A PEGADINHA: frontend e backend compartilham caminhos. `/login`, `/tickets`,
 * `/contacts`, `/settings`, `/users` e `/tags` são rota de tela no React E rota
 * da API. Só o caminho não decide para onde mandar — quem decide é o `Accept`:
 * navegação de navegador pede `text/html`, chamada de API não. Sem essa
 * distinção, abrir /login devolve "Cannot GET /login" do Express.
 */
const proxy = require("http-proxy-middleware");

const TARGET =
  process.env.REACT_APP_PROXY_TARGET || "https://api2.destaqueseagora.com.br";

// Caminhos que o CRA nunca serve — vão para a API mesmo em navegação direta
// (abrir o PDF de uma O.S. numa aba nova, por exemplo).
const ALWAYS_PROXY = ["/api", "/public", "/socket.io"];

// Prefixos do backend. Conferidos contra os `routes.use(...)` de
// backend/src/routes/index.ts: só /auth e os webhooks têm prefixo próprio —
// todo o resto é montado na raiz, então o caminho interno já é o de topo.
//
// Repare que /login, /logout, /me, /signup e /refresh_token NÃO estão aqui:
// existem só sob /auth. Listá-los faria o proxy roubar as telas de mesmo nome
// do React Router.
const API_PREFIXES = [
  "/announcements",
  "/auth",
  "/campaign-settings",
  "/campaigns",
  "/chats",
  "/companies",
  "/companiesPlan",
  "/contact-list-items",
  "/contact-lists",
  "/contacts",
  "/dashboard",
  "/files",
  "/flowbuilder",
  "/flowcampaign",
  "/flowdefault",
  "/forgetpassword",
  "/helps",
  "/hub-webhook",
  "/iasolution-webhook",
  "/invoices",
  "/kanban",
  "/messages",
  "/meta-ads",
  "/plans",
  "/prompt",
  "/queue",
  "/queue-options",
  "/queueIntegration",
  "/quick-messages",
  "/reports",
  "/satisfaction-surveys",
  "/schedules",
  "/service-orders",
  "/settings",
  "/subscription",
  "/tags",
  "/ticket",
  "/ticket-notes",
  "/ticket-tags",
  "/tickets",
  "/uazapi-webhook",
  "/users",
  "/webhooks",
  "/whatsapp",
];

const matches = (pathname, prefixes) =>
  prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

// O navegador manda `Accept: text/html,...` ao navegar. O axios manda
// `application/json, text/plain, */*` — nunca text/html.
const isNavigation = (req) => (req.headers.accept || "").includes("text/html");

const shouldProxy = (pathname, req) => {
  if (matches(pathname, ALWAYS_PROXY)) return true;
  if (isNavigation(req)) return false; // deixa o React Router resolver a tela
  return matches(pathname, API_PREFIXES);
};

module.exports = function (app) {
  app.use(
    proxy(shouldProxy, {
      target: TARGET,
      changeOrigin: true,
      secure: true,
      // Sem `ws: true` de propósito. O socket do app usa só polling
      // (SocketContext.js: transports: ["polling"]), que é HTTP comum e passa
      // pelo proxy normal. Ligar ws faz o proxy interceptar o upgrade de
      // WebSocket do HMR do webpack e a página trava carregando.
      logLevel: "warn",
      // O cookie de refresh vem com domínio da API; sem reescrever, o navegador
      // descarta e a sessão morre no primeiro refresh de token.
      cookieDomainRewrite: "localhost",
      onProxyReq: (proxyReq) => {
        // O backend só reconhece a origem oficial. Como quem chama agora é o
        // dev server (e não o navegador), mandamos a origem que ele espera.
        proxyReq.setHeader("origin", "https://atende.destaqueseagora.com.br");
      },
    })
  );
};
