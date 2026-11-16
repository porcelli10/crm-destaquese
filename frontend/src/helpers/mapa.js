/*
 * Leaflet carregado sob demanda, só quando uma tela com mapa abre.
 *
 * Não é dependência do package.json de propósito: o `frontend/yarn.lock` da
 * VPS tem uma modificação local que o deploy não pode tocar (CLAUDE.md), e o
 * mapa só aparece em três telas. Versão FIXA e com SRI — o navegador recusa o
 * arquivo se a CDN entregar outro conteúdo.
 */

const BASE = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4";
const JS_SRI = "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH";
const CSS_SRI = "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H";

let carregando = null;

export const carregarLeaflet = () => {
  if (window.L) return Promise.resolve(window.L);
  if (carregando) return carregando;

  carregando = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = `${BASE}/leaflet.css`;
    css.integrity = CSS_SRI;
    css.crossOrigin = "anonymous";
    document.head.appendChild(css);

    const js = document.createElement("script");
    js.src = `${BASE}/leaflet.js`;
    js.integrity = JS_SRI;
    js.crossOrigin = "anonymous";
    js.onload = () => resolve(window.L);
    js.onerror = () => {
      carregando = null;
      reject(new Error("Não foi possível carregar o mapa."));
    };
    document.head.appendChild(js);
  });
  return carregando;
};

/** Mapa base OpenStreetMap (atribuição obrigatória pela política de uso). */
export const camadaBase = (L) =>
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });

/** "há 12 s", "há 3 min" — idade da última posição. */
export const haQuanto = (iso) => {
  if (!iso) return "sem posição ainda";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  return `há ${Math.round(m / 60)} h`;
};

export const distanciaTexto = (m) => {
  if (m === null || m === undefined) return null;
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;
};
