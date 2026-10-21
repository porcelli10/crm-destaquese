/**
 * A página do site de onde veio o clique, como rótulo de relatório.
 *
 * A landing manda a URL inteira em `pagina` (com `gclid`, `gad_campaignid`,
 * `utm_*` e o que mais o Google pendurar). Agrupar por ela crua daria uma linha
 * por clique; o que o lojista quer é "quantos vieram de /iphones".
 *
 * Fica: domínio (sem `www.`) + caminho, em minúsculas, sem a barra do fim.
 * Sai: esquema, query string e âncora. `https://www.ibtechmanaus.com/iphones/?gclid=…`
 * vira `ibtechmanaus.com/iphones`; a raiz vira só o domínio.
 *
 * O domínio fica de propósito: a mesma empresa pode ter dois sites, e o `/`
 * de um não é o `/` do outro.
 *
 * URL que não dá para ler devolve null — nunca o texto cru, que viraria uma
 * linha com lixo no relatório.
 */
const TAMANHO_MAXIMO = 300;

export const paginaDoClique = (url?: string | null): string | null => {
  const bruto = String(url || "").trim();
  if (!bruto) return null;

  const comEsquema = /^[a-z][a-z0-9+.-]*:\/\//i.test(bruto)
    ? bruto
    : `https://${bruto}`;

  let u: URL;
  try {
    u = new URL(comEsquema);
  } catch (e) {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (!host) return null;

  let caminho = u.pathname || "";
  try {
    caminho = decodeURIComponent(caminho);
  } catch (e) {
    // caminho com % solto: fica como veio
  }
  caminho = caminho.toLowerCase().replace(/\/+$/, "");

  return `${host}${caminho}`.slice(0, TAMANHO_MAXIMO);
};
