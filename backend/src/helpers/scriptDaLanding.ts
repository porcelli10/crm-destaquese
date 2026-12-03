/**
 * O script que a landing page do cliente carrega de `/landing/clique.js`.
 *
 * ## Por que servido daqui, e não colado inteiro na página
 *
 * O trecho antigo era colado INTEIRO no site do cliente. Toda correção exigia
 * que cada cliente trocasse o código — e foi assim que a IBTECH parou de
 * registrar cliques em 01/12/2026: alguém editou a página no Elementor, o
 * atributo `data-whatsapp` sumiu dos botões, e o script colado não tinha como
 * aprender a capturar o link do WhatsApp sozinho.
 *
 * Agora a página tem UMA linha (`<script src=... data-chave=...>`) e a lógica
 * mora aqui: mudar este arquivo e fazer deploy muda todas as landings.
 *
 * ## O que ele captura
 *
 * - todo link de WhatsApp (`wa.me`, `api.whatsapp.com`, `web.whatsapp.com`,
 *   `whatsapp://`), mantendo o número e o texto do próprio botão;
 * - todo elemento com `data-whatsapp` (usa `data-numero` / `data-texto` da tag);
 * - o botão flutuante do plugin Joinchat.
 *
 * Um ouvinte só, no documento: pega botão que aparece depois (popup,
 * carrossel) e não conta duas vezes o link que também tem `data-whatsapp`.
 *
 * ## Convive com o trecho ANTIGO na mesma página
 *
 * O trecho antigo (colado inteiro) ouve no próprio botão `[data-whatsapp]` e
 * chama `preventDefault`. Este ouve no documento, na fase de BOLHA — ou seja,
 * depois dele — e desiste quando o clique já veio com `defaultPrevented`.
 * Resultado: botão marcado continua com o antigo, o resto fica com este, e
 * nenhum clique é registrado duas vezes. Não use a fase de captura aqui: ela
 * rodaria antes do antigo e os dois registrariam o mesmo clique.
 *
 * ## Configuração pela própria tag
 *
 * `data-chave` (obrigatória), `data-numero` e `data-texto`. O endereço do CRM
 * sai do `src` da tag, então funciona igual nas duas VPS.
 *
 * Sem barra invertida no texto abaixo: dentro de template literal ela seria
 * comida pelo TypeScript e o regex do navegador mudaria de sentido.
 */
export const SCRIPT_DA_LANDING = `(function () {
  if (window.__destaqueseClique) return;
  window.__destaqueseClique = true;

  var tag = document.currentScript ||
    document.querySelector('script[src*="/landing/clique.js"]');
  if (!tag) return;
  var CHAVE  = tag.getAttribute("data-chave") || "";
  var NUMERO = tag.getAttribute("data-numero") || "";
  var TEXTO  = tag.getAttribute("data-texto") || "";
  var CRM;
  try { CRM = new URL(tag.src).origin; } catch (err) { return; }
  if (!/^[a-f0-9]{32}$/.test(CHAVE)) return;

  var p = new URLSearchParams(location.search);
  var codigo = (Math.random().toString(36).slice(2) +
                Math.random().toString(36).slice(2)).slice(0, 8);

  function doWhatsapp(href) {
    try {
      var u = new URL(href, location.href);
      var host = u.hostname.replace(/^www[.]/, "");
      if (host === "wa.me") {
        return { numero: u.pathname.split("/")[1] || "",
                 texto: u.searchParams.get("text") || "" };
      }
      if (host === "api.whatsapp.com" || host === "web.whatsapp.com" ||
          u.protocol === "whatsapp:") {
        return { numero: u.searchParams.get("phone") || "",
                 texto: u.searchParams.get("text") || "" };
      }
    } catch (err) {}
    return null;
  }

  function registrar() {
    try {
      navigator.sendBeacon(CRM + "/public/clique/" + CHAVE, JSON.stringify({
        codigo:       codigo,
        gclid:        p.get("gclid")        || "",
        wbraid:       p.get("wbraid")       || "",
        gbraid:       p.get("gbraid")       || "",
        fbclid:       p.get("fbclid")       || "",
        utm_source:   p.get("utm_source")   || "",
        utm_medium:   p.get("utm_medium")   || "",
        utm_campaign: p.get("utm_campaign") || "",
        utm_content:  p.get("utm_content")  || "",
        utm_term:     p.get("utm_term")     || "",
        pagina:       location.href
      }));
    } catch (err) {}
  }

  function abrir(numero, texto, novaAba) {
    var url = "https://wa.me/" + String(numero).replace(/[^0-9]/g, "") +
      "?text=" + encodeURIComponent((texto ? texto + " " : "") + "[g" + codigo + "]");
    if (novaAba && window.open(url, "_blank")) return;
    location.href = url;
  }

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 ||
        e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var alvo = e.target && e.target.closest
      ? e.target.closest("a[href], [data-whatsapp]") : null;
    if (!alvo) return;
    var wa = alvo.getAttribute("href") ? doWhatsapp(alvo.getAttribute("href")) : null;
    if (!wa && !alvo.hasAttribute("data-whatsapp")) return;
    var numero = (wa && wa.numero) || NUMERO;
    if (!numero) return;
    e.preventDefault();
    registrar();
    abrir(numero, wa ? wa.texto : TEXTO, alvo.getAttribute("target") === "_blank");
  });

  // O trecho antigo, colado inteiro na página, também pode ouvir o Joinchat
  // (a IBTECH acrescentou à mão). O evento dele nem sempre é cancelável, então
  // o defaultPrevented não basta: com o antigo presente, o Joinchat é dele.
  var antigoNaPagina = Array.prototype.some.call(
    document.querySelectorAll("script:not([src])"),
    function (s) { return (s.textContent || "").indexOf("/public/clique/") >= 0; });

  document.addEventListener("joinchat:open", function (e) {
    if (!NUMERO || e.defaultPrevented || antigoNaPagina) return;
    if (e.detail && e.detail.chat_channel && e.detail.chat_channel !== "whatsapp") return;
    if (e.preventDefault) e.preventDefault();
    registrar();
    abrir(NUMERO, TEXTO, false);
  });
})();
`;
