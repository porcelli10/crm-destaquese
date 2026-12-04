/**
 * O passo de avaliação do Google, antes do cadastro da roleta.
 *
 * ## Não há como saber se a pessoa avaliou
 *
 * O Google não devolve nada para quem mandou o cliente até lá — não há
 * callback, não há webhook, não há endpoint para perguntar depois. Então este
 * passo é de EXPERIÊNCIA, não de verificação: o clique em "Avaliar no Google"
 * abre o perfil da loja numa aba nova e libera o formulário no mesmo gesto.
 *
 * É por isso que o `GirarRoletaService` **não** foi tocado. Uma trava no
 * servidor aqui não travaria nada (bastaria chamar a rota direto) e ainda
 * quebraria a página do cliente que estivesse com bundle antigo — o custo de
 * fingir uma garantia que não existe.
 *
 * ## Ligado sem link não liga
 *
 * `deveMostrarAvaliacao` exige as duas coisas. O interruptor sozinho poria na
 * frente do cadastro um botão que não vai a lugar nenhum — e, como o cadastro
 * fica atrás dele, a campanha inteira pararia de receber lead sem nada na tela
 * dizendo por quê. Um cartaz já impresso não se corrige rápido.
 */

/** O maior link real medido em produção tem ~150 caracteres. */
import AppError from "../errors/AppError";

const TAMANHO_MAXIMO = 500;

/** Esquemas que executam código em vez de navegar. */
const ESQUEMAS_PROIBIDOS = /^\s*(javascript|data|vbscript|file):/i;

/**
 * Devolve a URL pronta para virar `href`, ou `null` quando não dá para usar.
 *
 * Aceita o link colado sem esquema (`g.page/r/.../review`), que é como ele sai
 * do painel do Google Meu Negócio na maioria das vezes — recusar isso faria o
 * admin brigar com o campo sem entender o que falta.
 *
 * **Não restringe o host a domínios do Google de propósito.** Medido nas
 * mensagens em produção, as lojas usam pelo menos três formatos —
 * `g.page/r/<id>/review`, `search.google.com/local/writereview?placeid=…` e
 * links de mapa —, e uma lista fechada recusaria o quarto formato em silêncio,
 * com o admin achando que digitou errado.
 */
export const normalizarUrlDeAvaliacao = (
  valor: string | null | undefined
): string | null => {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return null;
  if (bruto.length > TAMANHO_MAXIMO) return null;
  if (ESQUEMAS_PROIBIDOS.test(bruto)) return null;

  const comEsquema = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`;

  try {
    const url = new URL(comEsquema);
    // `new URL("https://")` não lança, só devolve host vazio — e um href sem
    // host é um botão que não faz nada.
    if (!url.hostname || !url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
};

/**
 * O passo só existe quando está ligado E tem para onde mandar.
 */
export const deveMostrarAvaliacao = (roleta: {
  googleReviewEnabled?: boolean | null;
  googleReviewUrl?: string | null;
}): boolean =>
  Boolean(roleta.googleReviewEnabled) &&
  Boolean(normalizarUrlDeAvaliacao(roleta.googleReviewUrl));

/**
 * O link do cadastro da empresa: `undefined` = não mexe no gravado; vazio =
 * apaga; link inválido = erro com a frase.
 */
export const linkDeAvaliacaoDoCadastro = (valor: unknown): string | null | undefined => {
  if (valor === undefined) return undefined;
  if (valor === null || String(valor).trim() === "") return null;
  const url = normalizarUrlDeAvaliacao(String(valor));
  if (!url) throw new AppError("Link de avaliação do Google inválido.", 400);
  return url;
};
