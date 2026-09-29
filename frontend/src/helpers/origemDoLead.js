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

/* ------------------------------------------------------------------ *
 *  A origem que NÃO vem da plataforma
 * ------------------------------------------------------------------ *
 *
 * O referral acima é a Meta contando de qual anúncio o lead veio. Ele só
 * existe no Click-to-WhatsApp — e a maior parte do tráfego pago de vários
 * clientes não é Meta.
 *
 * O que chega no lugar dele é um TEXTO: a landing page monta o link como
 * `wa.me/55...?text=Olá, vim do Google...`, o WhatsApp abre a conversa com
 * essa frase pronta e a pessoa aperta enviar. O backend reconhece a frase
 * (`LeadOriginRules`, confirmadas pelo admin na tela de Origem dos leads) e
 * manda `origem: { plataforma, campanha }` no card.
 *
 * ## Um campo só chega ao card
 *
 * A precedência é resolvida no BACKEND: havendo referral da Meta, `origem` vem
 * nula. Aqui não se escolhe nada — se as duas telas escolhessem, um dia
 * discordariam. O que estas funções fazem é só escrever.
 */

// A plataforma é um valor fechado no backend (`plataformasDeOrigem.ts`); o
// rótulo em português é daqui, como já acontece com o tipo do anúncio.
const ROTULO_POR_PLATAFORMA = {
  google: "Google",
  meta: "Meta",
  instagram: "Instagram",
  site: "Site",
  tiktok: "TikTok",
  outro: "Outra origem",
  // Origens ditas À MÃO no card (`Tickets.leadSource`). Desde 2026-09-29 o
  // relatório as conta como plataforma quando elas contradizem a prova (ver
  // MANUAL_VENCE_SQL no backend) — sem rótulo aqui, "indicacao" apareceria
  // cru no gráfico e o filtro não a ofereceria.
  facebook: "Facebook",
  whatsapp: "WhatsApp",
  indicacao: "Indicação",
  prospeccao: "Prospecção / lista",
  fachada: "Fachada",
};

/**
 * As plataformas, em formato de opção de filtro ({id, name}).
 *
 * Sai da MESMA lista dos rótulos: um segundo array aqui faria o filtro
 * oferecer uma plataforma que a tela não sabe nomear, ou o contrário.
 */
export const OPCOES_DE_PLATAFORMA = Object.entries(ROTULO_POR_PLATAFORMA).map(
  ([id, name]) => ({ id, name })
);

export const rotuloDaPlataforma = (plataforma) =>
  ROTULO_POR_PLATAFORMA[plataforma] || "Outra origem";

/**
 * O texto curto do card. A campanha vem primeiro porque é o que distingue um
 * lead do outro — a plataforma se repete em todos e, sozinha, não responde
 * nada além de "veio de fora".
 */
export const rotuloDaOrigem = (origem) => {
  if (!origem) return "";
  if (!origem.campanha) return rotuloDaPlataforma(origem.plataforma);
  /*
   * O GRUPO de anúncios entra colado na campanha ("protec-importadas-a ›
   * Miele"): numa campanha por marca é ele que distingue um lead do outro —
   * os oito grupos da "Importadas A" chegam com a mesma frase, e o card só
   * com a campanha diria a mesma coisa para todos. Ele só existe quando a
   * landing registrou o clique; pela frase, o card fica como sempre foi.
   */
  return origem.grupo ? `${origem.campanha} › ${origem.grupo}` : origem.campanha;
};

export const detalheDaOrigem = (origem) => {
  if (!origem) return "";
  const partes = [rotuloDaPlataforma(origem.plataforma)];
  if (origem.campanha) partes.push(origem.campanha);
  if (origem.grupo) partes.push(`grupo ${origem.grupo}`);
  // A palavra-chave só chega ao detalhe (a listagem do Kanban não a carrega):
  // é o que a pessoa pesquisou, e responde "por que este lead caiu aqui".
  if (origem.palavraChave) partes.push(`pesquisou "${origem.palavraChave}"`);
  return partes.join(" · ");
};

/**
 * Como a origem foi reconhecida, para o detalhe não afirmar "pela frase" num
 * lead que veio do clique registrado — que é a fonte melhor, com o gclid.
 */
export const comoFoiReconhecida = (origem) =>
  origem?.peloClique
    ? "reconhecido pelo clique registrado na landing page"
    : "reconhecido pela frase da primeira mensagem";

/* ------------------------------------------------------------------ *
 *  O que o card desenha, seja qual for a fonte
 * ------------------------------------------------------------------ *
 *
 * Uma função só, para o card do Kanban e o modal de detalhes não divergirem —
 * a mesma razão que juntou `rotuloDoAnuncio` e `detalheDoAnuncio` aqui.
 * Devolve `null` quando não há origem nenhuma: card sem origem não desenha
 * linha, e escrever "sem origem" em todos os outros encheria o quadro de uma
 * informação que só importa quando existe.
 */
export const origemDoCard = (ticket) => {
  if (ticket?.referral) {
    return {
      fonte: "anuncio",
      rotulo: rotuloDoAnuncio(ticket.referral),
      detalhe: detalheDoAnuncio(ticket.referral),
    };
  }

  if (ticket?.origem) {
    return {
      fonte: "origem",
      rotulo: rotuloDaOrigem(ticket.origem),
      detalhe: detalheDaOrigem(ticket.origem),
    };
  }

  return null;
};
