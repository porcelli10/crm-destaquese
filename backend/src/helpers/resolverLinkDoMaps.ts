import https from "https";
import { URL } from "url";

import { extrairCoordenadas, Coordenadas, ehLinkEncurtado } from "./localizacaoParaEnvio";
import { logger } from "../utils/logger";

/**
 * Abre o link encurtado do Google Maps e lê as coordenadas do destino.
 *
 * ## Por que isto passou a existir
 *
 * O reconhecedor recusava `maps.app.goo.gl/...` e mandava "abrir no navegador
 * primeiro". A recusa estava documentada como decisão — e a decisão estava
 * errada, porque esse link **não é um caso de borda: é o que o botão
 * Compartilhar do app do Google Maps produz**. Ou seja, o caminho que o próprio
 * Maps oferece ao atendente era exatamente o que o CRM não aceitava. O Fabio
 * bateu nisso no primeiro uso.
 *
 * ## Não é Geocoding, e por isso não custa nada
 *
 * A objeção original — chave, cobrança por consulta, endereço do cliente saindo
 * para um terceiro — vale para a **API de Geocoding**, que traduz endereço em
 * coordenada. Aqui não há nada disso: o encurtador responde um **redirecionamento**
 * e as coordenadas vêm no `Location`. Uma requisição, sem chave, sem custo, e o
 * único dado que sai é o próprio link que o atendente ia abrir no navegador de
 * qualquer forma.
 *
 * ## As guardas
 *
 * - **Só hosts do Google**, conferidos a cada salto. Um encurtador é, por
 *   definição, um redirecionamento controlado por terceiro: sem a lista, ele
 *   apontaria para onde quisesse e isto viraria um scanner de rede interna
 *   (SSRF) acionável por quem cola um link no painel.
 * - **Nunca lê o CORPO**, só os cabeçalhos. Não há por que baixar HTML.
 * - **Teto de saltos e relógio curto**: quem está esperando é uma pessoa com o
 *   cliente na conversa.
 * - **Nunca lança.** Falhando, devolve `null` e quem chama volta à recusa
 *   explicativa de sempre — melhor recusar do que inventar uma coordenada, que
 *   sairia para o cliente e não tem desfazer.
 */

const HOSTS_PERMITIDOS = [
  "maps.app.goo.gl",
  "goo.gl",
  "www.google.com",
  "google.com",
  "maps.google.com",
  "www.google.com.br",
  "google.com.br",
  "maps.google.com.br"
];

const MAX_SALTOS = 5;
const TIMEOUT_MS = 6000;

const permitido = (url: string): boolean => {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return HOSTS_PERMITIDOS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
};

/** Um salto: devolve o `Location`, ou `null` quando não é redirecionamento. */
const umSalto = (url: string): Promise<string | null> =>
  new Promise(resolve => {
    const req = https.request(
      url,
      {
        method: "HEAD",
        timeout: TIMEOUT_MS,
        headers: {
          /*
           * Sem `User-Agent` de navegador o encurtador às vezes devolve uma
           * página de consentimento em vez do redirecionamento.
           */
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
            "(KHTML, like Gecko) Chrome/120.0 Safari/537.36",
          "Accept-Language": "pt-BR,pt;q=0.9"
        }
      },
      res => {
        const destino = res.headers.location;
        // O corpo é descartado sem ser lido: só os cabeçalhos interessam.
        res.resume();
        resolve(typeof destino === "string" ? destino : null);
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });

    req.on("error", () => resolve(null));

    req.end();
  });

export const resolverLinkDoMaps = async (
  valor: string
): Promise<Coordenadas | null> => {
  let atual = String(valor || "").trim();

  if (!permitido(atual)) return null;

  for (let i = 0; i < MAX_SALTOS; i += 1) {
    const proximo = await umSalto(atual);

    if (!proximo) break;

    /*
     * O destino pode vir relativo. Resolvê-lo contra a URL atual é o que o
     * navegador faria — e o resultado passa pela mesma lista de hosts.
     */
    let absoluto: string;

    try {
      absoluto = new URL(proximo, atual).toString();
    } catch {
      break;
    }

    if (!permitido(absoluto)) {
      logger.warn(
        `[localizacao] link encurtado apontou para host fora da lista: ${absoluto.slice(0, 120)}`
      );
      return null;
    }

    /*
     * A coordenada é procurada a CADA salto, e não só no fim: o Google às
     * vezes passa por uma URL de consentimento depois da que já tinha as
     * coordenadas, e parar só no último salto as perderia.
     */
    const coord = extrairCoordenadas(absoluto);
    if (coord) return coord;

    atual = absoluto;
  }

  return null;
};

/**
 * As coordenadas do que o atendente colou, resolvendo o link encurtado quando
 * for o caso.
 *
 * A rede só é tocada quando o texto É um link encurtado — colar coordenadas ou
 * uma URL completa continua sendo instantâneo e offline.
 */
export const coordenadasDoQueFoiColado = async (
  valor: unknown
): Promise<Coordenadas | null> => {
  const direto = extrairCoordenadas(valor);
  if (direto) return direto;

  const texto = String(valor ?? "").trim();

  if (!ehLinkEncurtado(texto)) return null;

  return resolverLinkDoMaps(texto);
};

export default coordenadasDoQueFoiColado;
