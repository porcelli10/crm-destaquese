/**
 * O texto que identifica o anúncio de onde o lead veio.
 *
 * ## O `headline` NÃO serve para isso
 *
 * Ele é o rótulo do BOTÃO do anúncio, não o nome dele. Medido na produção em
 * 2026-08-19, nos 735 referrals da base: em 296 referrals da IBTECH (empresa
 * 9), **229 têm `headline` "Saiba Mais!"** — o mesmo texto para três anúncios
 * diferentes. Um card escrevendo o headline diria "Saiba Mais!" em 77% das
 * conversas vindas de anúncio, que é o mesmo que não dizer nada.
 *
 * A **primeira linha do `body`** é o que separa um anúncio do outro
 * ("VOCÊ NÃO PRECISA FICAR COM A SUA JBL QUEBRADA!", "ECONOMIZE NO REPARO DO
 * SEU APARELHO..."). Nas 8 empresas com referral, ela distingue mais anúncios
 * que o headline em 5 delas e empata nas outras 3 — nunca distingue menos.
 *
 * ## Por que cortar
 *
 * O `body` inteiro tem **529 caracteres em média e 1.060 no pior caso**. O
 * Kanban da IBTECH devolve 6.522 cards de uma vez (não pagina, de propósito —
 * a contagem da coluna precisa do total), e mandar o corpo cru dos 296
 * referrais somaria ~157 KB a um payload que já tem ~1,8 MB. A primeira linha
 * tem 54 caracteres em média: ~16 KB, dez vezes menos, e é tudo que cabe num
 * card de pipeline.
 *
 * O corpo completo continua saindo em `GET /kanban/tickets/:id/conversion`,
 * que é por ticket e só é chamado quando alguém abre os detalhes.
 *
 * ## Nada aqui identifica UNICAMENTE o anúncio
 *
 * Quem faz isso é o `sourceId` (36 anúncios distintos na base), e ele é um
 * número que ninguém reconhece. Dois anúncios com a mesma primeira linha vão
 * aparecer iguais no card — é limite do que a Meta manda no referral, não da
 * tela. O `sourceId` vai junto no payload para quem precisar cruzar.
 */
export const LIMITE_DO_RESUMO = 120;

interface Referral {
  headline?: string | null;
  body?: string | null;
}

const primeiraLinhaUtil = (texto?: string | null): string => {
  if (!texto) return "";
  const linha = texto
    .split("\n")
    .map(l => l.trim())
    .find(l => l.length > 0);
  return linha || "";
};

const cortar = (texto: string): string =>
  texto.length > LIMITE_DO_RESUMO
    ? `${texto.slice(0, LIMITE_DO_RESUMO).trimEnd()}…`
    : texto;

/**
 * Devolve a linha que identifica o anúncio, ou `null` quando o referral não
 * traz texto nenhum. **Null, e não uma frase inventada:** quem monta a tela
 * decide o que escrever quando não há texto, e um "Anúncio" cravado aqui
 * apareceria igual em português dentro de qualquer idioma.
 */
const resumoDoAnuncio = (referral?: Referral | null): string | null => {
  if (!referral) return null;

  const doCorpo = primeiraLinhaUtil(referral.body);
  if (doCorpo) return cortar(doCorpo);

  const doTitulo = primeiraLinhaUtil(referral.headline);
  if (doTitulo) return cortar(doTitulo);

  return null;
};

export default resumoDoAnuncio;
