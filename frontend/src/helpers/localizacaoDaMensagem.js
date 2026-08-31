/**
 * Lê a localização que está gravada numa mensagem.
 *
 * ## O corpo é uma URL, e vai continuar sendo
 *
 * Desde sempre o CRM grava localização como
 * `https://maps.google.com/maps?q=<lat>,<lng>` no corpo — os quatro webhooks
 * fazem isso, e são 1.281 mensagens em 13 empresas (758 recebidas, 523
 * enviadas), a mais antiga de 21/02.
 *
 * Trocar esse corpo por JSON consertaria o desenho e quebraria o passado: a
 * prévia da lista de atendimentos, o card do Kanban, o Painel "Ao vivo" e o PDF
 * da conversa leem o corpo. Por isso o corpo fica, e o que é NOVO (nome do
 * local e endereço, que a Meta manda e o CRM descartava) vai em
 * `Messages.dataJson`, ao lado.
 *
 * Ou seja: mensagem antiga vira card com coordenadas; mensagem nova vira card
 * com nome e endereço. O histórico inteiro se conserta no deploy, que é a mesma
 * escolha feita no card de contato compartilhado.
 *
 * ## O reconhecimento é APERTADO, de propósito
 *
 * Só o padrão que o próprio CRM grava — `maps.google.com/maps?q=` seguido de
 * duas coordenadas. Um `maps.app.goo.gl/...` ou um link de rota colado pelo
 * atendente **não** vira card: aquilo é uma mensagem de texto com um link, e
 * transformá-la em card de localização afirmaria uma coordenada que ninguém
 * mandou.
 *
 * Qualquer falha devolve `null` e a mensagem é desenhada como texto — balão com
 * link é ruim, balão vazio é pior.
 */

// `maps.google.com/maps?q=<lat>,<lng>`, com ou sem http/https e www.
const PADRAO_DA_URL =
  /https?:\/\/(?:www\.)?maps\.google\.com\/maps\?q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i;

/**
 * A assinatura que o CRM antigo escrevia no começo do corpo (`*Fulano:*`). Ela
 * é a única autoria que aquele histórico tem, então continua no corpo — mas
 * dentro do card ela seria ruído: quem enviou já está no selo do balão.
 */
const ASSINATURA = /^\*[^*\n]+:\*\s*/;

const ehNumero = (v) => typeof v === "number" && Number.isFinite(v);

const coordenadaValida = (lat, lng) =>
  ehNumero(lat) && ehNumero(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * O que sobra do corpo depois de tirar a URL e a assinatura — nas mensagens
 * antigas é ali que mora o endereço, quando alguém o digitou.
 */
const textoSolto = (corpo, urlCasada) =>
  String(corpo)
    .replace(urlCasada, " ")
    .replace(ASSINATURA, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(", ")
    // Tirar a URL do meio de uma frase deixa um buraco de espaços; sem
    // colapsar, ele aparece dentro do card.
    .replace(/\s{2,}/g, " ")
    .trim();

/**
 * @returns {{latitude:number, longitude:number, nome:string|null,
 *            endereco:string|null, url:string}|null}
 */
export const lerLocalizacao = (mensagem) => {
  if (!mensagem) return null;

  const corpo = typeof mensagem === "string" ? mensagem : mensagem.body;
  if (!corpo || typeof corpo !== "string") return null;

  const casou = corpo.match(PADRAO_DA_URL);
  if (!casou) return null;

  const latitude = Number(casou[1]);
  const longitude = Number(casou[2]);
  if (!coordenadaValida(latitude, longitude)) return null;

  /*
   * O `dataJson` vence o corpo quando existe: ele traz o nome e o endereço que
   * a Meta mandou, enquanto o corpo tem no máximo o que alguém digitou. Nunca
   * derruba a leitura — JSON corrompido cai no card só com as coordenadas, que
   * é o comportamento de toda mensagem anterior a 2026-08-31.
   */
  let doPayload = null;
  if (typeof mensagem === "object" && mensagem.dataJson) {
    try {
      const bruto = JSON.parse(mensagem.dataJson);
      if (bruto && typeof bruto === "object") doPayload = bruto;
    } catch (e) {
      doPayload = null;
    }
  }

  const solto = textoSolto(corpo, casou[0]);
  const nome = (doPayload?.nome || "").trim() || null;
  const endereco = (doPayload?.endereco || "").trim() || solto || null;

  return {
    latitude,
    longitude,
    nome,
    // O endereço não repete o nome: no WhatsApp eles são duas linhas, e a
    // segunda em branco é melhor do que a segunda igual à primeira.
    endereco: endereco && endereco !== nome ? endereco : null,
    url: casou[0]
  };
};

/**
 * Uma linha para a lista de atendimentos, o card do Kanban e o PDF — os lugares
 * onde não cabe um card. É o que o WhatsApp mostra na lista de conversas.
 */
export const previaDaLocalizacao = (mensagem) => {
  const loc = lerLocalizacao(mensagem);
  if (!loc) return null;
  if (loc.nome) return `Localização: ${loc.nome}`;
  return "Localização";
};

export default lerLocalizacao;
