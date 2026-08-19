/**
 * Como o anúncio de origem do lead é escrito na tela.
 *
 * O backend já manda o `resumo` (a primeira linha do corpo do anúncio, cortada
 * — ver `helpers/resumoDoAnuncio.ts` lá, que explica por que não é o
 * `headline`: "Saiba Mais!" é o rótulo do botão e se repete em 229 dos 296
 * referrals da IBTECH). Aqui fica só o que fazer quando ele não vem.
 *
 * Uma implementação para o card do Kanban e para o modal de detalhes: com duas,
 * o mesmo lead apareceria com nomes diferentes nas duas telas, e quem estivesse
 * conferindo a origem acharia que uma das duas está errada.
 */

// "ad" e "post" são os dois valores que a Meta manda em `sourceType`. Post
// orgânico também gera referral, e chamar os dois de "anúncio" faria o
// relatório de mídia paga não bater com o que a tela mostra.
const ROTULO_POR_TIPO = {
  ad: "Anúncio",
  post: "Publicação",
};

export const tipoDoAnuncio = (referral) =>
  ROTULO_POR_TIPO[referral?.sourceType] || "Anúncio";

/**
 * O texto curto que vai no card. Nunca devolve vazio: um chip em branco lê
 * como defeito, e "veio de anúncio" já é informação mesmo sem saber de qual.
 */
export const rotuloDoAnuncio = (referral) => {
  if (!referral) return "";
  return referral.resumo || tipoDoAnuncio(referral);
};

/**
 * O texto do tooltip. Diz o tipo e o id — o `sourceId` é a ÚNICA coisa que
 * identifica o anúncio sem ambiguidade (dois anúncios podem abrir com a mesma
 * frase), e é por ele que se cruza com o Gerenciador de Anúncios.
 */
export const detalheDoAnuncio = (referral) => {
  if (!referral) return "";
  const partes = [tipoDoAnuncio(referral)];
  if (referral.resumo) partes.push(referral.resumo);
  if (referral.sourceId) partes.push(`id ${referral.sourceId}`);
  return partes.join(" · ");
};
