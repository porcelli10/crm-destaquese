import AppError from "../errors/AppError";

/**
 * Entende a localização que o atendente informou para enviar.
 *
 * ## Por que aceitar um LINK, e não só as coordenadas
 *
 * Ninguém sabe de cor a latitude da própria loja. O que a pessoa tem é o link
 * que ela copia do Google Maps — e é isso que ela já vinha colando no campo de
 * texto, o que produziu boa parte das 523 localizações "enviadas" medidas em
 * produção (as que não são eco do celular).
 *
 * Formatos aceitos, todos vistos no que se cola na prática:
 *
 *     -3.06335, -59.93302
 *     https://maps.google.com/maps?q=-3.06335,-59.93302
 *     https://www.google.com/maps/@-3.06335,-59.93302,17z
 *     https://www.google.com/maps/place/Loja/@-3.06335,-59.93302,17z
 *     https://www.google.com/maps?q=loc:-3.06335,-59.93302
 *
 * ## O que ele NÃO faz, e isso é decisão
 *
 * **Não resolve endereço nem link encurtado.** `maps.app.goo.gl/xxx` e
 * "Av. Constantino Nery, 100" exigiriam consultar a API de Geocoding do Google
 * — chave, cobrança por consulta, e o endereço do cliente saindo do painel para
 * um terceiro. A recusa diz o que fazer: abrir o link no navegador e copiar as
 * coordenadas da barra de endereço.
 *
 * Recusar com o motivo na tela é melhor do que adivinhar uma coordenada: a
 * mensagem SAI para o cliente e não tem desfazer — é a mesma régua do número de
 * destino do template.
 */

export interface Coordenadas {
  latitude: number;
  longitude: number;
}

/*
 * Um par de coordenadas com vírgula no meio. O sinal e as casas decimais são
 * opcionais porque as duas grafias aparecem: o Maps escreve `-3.0633544921875`
 * e alguém pode digitar `-3,-59`.
 */
const PAR = /(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/;

const naFaixa = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

/**
 * Devolve as coordenadas, ou `null` quando não há nada reconhecível.
 *
 * Não lança: quem decide o que dizer ao usuário é quem chama — a rota lança
 * `AppError`, e o helper pode ser usado para só perguntar "isto é uma
 * localização?".
 */
/**
 * `3°03'48.1"S 59°55'58.9"W` — o que o botão "Copiar coordenadas" do app do
 * Google Maps devolve em boa parte dos aparelhos.
 *
 * Sem isto, quem usa o caminho que o PRÓPRIO Maps oferece leva a recusa. As
 * aspas variam (`"`, `”`, `''`) conforme o teclado, daí a classe.
 */
const DMS = new RegExp(
  "(\\d{1,3})\\s*°\\s*(\\d{1,2})\\s*['’]\\s*([\\d.]+)\\s*[\"”']?\\s*([NSns])" +
    "[\\s,]+" +
    "(\\d{1,3})\\s*°\\s*(\\d{1,2})\\s*['’]\\s*([\\d.]+)\\s*[\"”']?\\s*([LWEOlweo])"
);

const dmsParaDecimal = (
  g: string,
  m: string,
  s: string,
  hemisferio: string
): number => {
  const valor = Number(g) + Number(m) / 60 + Number(s) / 3600;
  // S e W (ou O, de Oeste) são negativos.
  return /[SsWwOo]/.test(hemisferio) ? -valor : valor;
};

export const extrairCoordenadas = (valor: unknown): Coordenadas | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  const dms = texto.match(DMS);

  if (dms) {
    const latitude = dmsParaDecimal(dms[1], dms[2], dms[3], dms[4]);
    const longitude = dmsParaDecimal(dms[5], dms[6], dms[7], dms[8]);
    if (naFaixa(latitude, longitude)) return { latitude, longitude };
  }

  /*
   * `!3d<lat>!4d<lng>` é a coordenada do MARCADOR, e vem antes do `@` de
   * propósito: numa URL de lugar o `@` é o centro da câmera, que pode estar a
   * dezenas de metros do ponto — e é o ponto que a pessoa quer mandar.
   */
  const doMarcador = texto.match(/!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);

  if (doMarcador) {
    const latitude = Number(doMarcador[1]);
    const longitude = Number(doMarcador[2]);
    if (naFaixa(latitude, longitude)) return { latitude, longitude };
  }

  /*
   * O `@lat,lng,zoom` do Maps vem ANTES do `?q=`, porque uma URL de lugar tem
   * os dois e o `q=` dela costuma ser o NOME do lugar, não a coordenada:
   * `/maps/place/Minha+Loja/@-3.06,-59.93,17z`. Procurando o par solto
   * primeiro, o `17z` do zoom nunca é confundido com longitude — ele não tem
   * vírgula antes de um número.
   */
  const depoisDoArroba = texto.match(/@(-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?)/);

  if (depoisDoArroba) {
    const casou = depoisDoArroba[1].match(PAR);

    if (casou) {
      const latitude = Number(casou[1]);
      const longitude = Number(casou[2]);
      if (naFaixa(latitude, longitude)) return { latitude, longitude };
    }
  }

  /*
   * ## A vírgula decimal do português, e o defeito que ela escondia
   *
   * Isto vem ANTES do `PAR`, e a ordem é a correção — não estilo.
   *
   * No Brasil se escreve `-3,06335`. Deixando o `PAR` ver esse texto, ele casa
   * `-3` como latitude e `063` como longitude (o `\d{1,3}` corta o decimal), e
   * **63 está dentro da faixa válida**: o resultado era uma coordenada no meio
   * do Oceano Índico, aceita em silêncio e enviada ao cliente. Recusar é ruim;
   * mandar o cliente para o lugar errado é pior, e não tem desfazer.
   *
   * O que distingue os dois papéis da vírgula é o ESPAÇO depois dela: o
   * separador tem, o decimal não. `-3,06335, -59,93302` é legível; sem nenhum
   * espaço não é, e aí a resposta é recusar.
   */
  const soTexto = !/https?:\/\//i.test(texto) && !texto.includes("/");

  /*
   * Com UMA vírgula só não há ambiguidade possível: `10,20` e `-3.06,-59.93`
   * são o par de sempre, porque um decimal em português sozinho seria UM
   * número, não duas coordenadas. A dúvida só nasce a partir da segunda
   * vírgula — e é lá que a guarda morde.
   */
  const virgulas = (texto.match(/,/g) || []).length;

  if (soTexto && virgulas >= 2 && /\d,\d/.test(texto)) {
    const ptBr = texto.match(
      /^\s*(-?\d{1,3},\d+)\s*(?:,\s+|[;\s]\s*)(-?\d{1,3},\d+)\s*$/
    );

    if (ptBr) {
      const latitude = Number(ptBr[1].replace(",", "."));
      const longitude = Number(ptBr[2].replace(",", "."));
      if (naFaixa(latitude, longitude)) return { latitude, longitude };
    }

    /*
     * Tem vírgula decimal mas não casou a forma legível: PARA AQUI.
     *
     * Cair no `PAR` daqui é justamente o caminho que produzia a coordenada
     * errada.
     */
    return null;
  }

  const casou = texto.match(PAR);

  if (casou) {
    const latitude = Number(casou[1]);
    const longitude = Number(casou[2]);
    if (naFaixa(latitude, longitude)) return { latitude, longitude };
  }

  return null;
};

/** Os encurtadores do Google. Ver `resolverLinkEncurtado`. */
export const ehLinkEncurtado = (valor: unknown): boolean =>
  /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(
    String(valor ?? "").trim()
  );

/**
 * O mesmo, mas exigindo — para quem vai enviar de verdade.
 */
export const coordenadasParaEnvio = (valor: unknown): Coordenadas => {
  const coord = extrairCoordenadas(valor);

  if (!coord) {
    throw new AppError(
      "Não reconheci a localização. Cole o link do Google Maps com as " +
        "coordenadas (ex.: https://maps.google.com/maps?q=-3.063,-59.933) ou " +
        "digite latitude e longitude separadas por vírgula. Link encurtado " +
        "(maps.app.goo.gl) precisa ser aberto no navegador primeiro.",
      400
    );
  }

  return coord;
};

/**
 * A URL que vai para o CORPO da mensagem.
 *
 * É o mesmo formato que os quatro webhooks gravam desde 21/02, e isso não é
 * cosmético: a prévia da lista de atendimentos, o card do Kanban, o Painel "Ao
 * vivo", o PDF da conversa e o card do balão leem o corpo. Uma localização
 * enviada que fosse gravada em outro formato apareceria diferente das 1.281 que
 * já existem.
 */
export const urlDaLocalizacao = ({
  latitude,
  longitude
}: Coordenadas): string =>
  `https://maps.google.com/maps?q=${latitude},${longitude}`;
