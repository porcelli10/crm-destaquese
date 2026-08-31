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
export const extrairCoordenadas = (valor: unknown): Coordenadas | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  /*
   * O `@lat,lng,zoom` do Maps vem ANTES do `?q=`, porque uma URL de lugar tem
   * os dois e o `q=` dela costuma ser o NOME do lugar, não a coordenada:
   * `/maps/place/Minha+Loja/@-3.06,-59.93,17z`. Procurando o par solto
   * primeiro, o `17z` do zoom nunca é confundido com longitude — ele não tem
   * vírgula antes de um número.
   */
  const depoisDoArroba = texto.match(/@(-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?)/);
  const alvo = depoisDoArroba ? depoisDoArroba[1] : texto;

  const casou = alvo.match(PAR);
  if (!casou) return null;

  const latitude = Number(casou[1]);
  const longitude = Number(casou[2]);

  return naFaixa(latitude, longitude) ? { latitude, longitude } : null;
};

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
