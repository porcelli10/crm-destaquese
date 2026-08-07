/**
 * Quantos segmentos (SMS cobrados) uma mensagem consome.
 *
 * O provedor não cobra por mensagem, cobra por **segmento**, e a conta não é
 * "dividir por 160". Duas regras decidem tudo:
 *
 * 1. **O alfabeto.** Cabendo tudo no GSM-03.38, são 160 caracteres por
 *    segmento. Um único caractere fora dele — "ã", "ç", "õ", emoji, aspas
 *    curvas que o Word insere sozinho — joga a mensagem inteira para UCS-2, e
 *    o limite despenca para **70**. Uma frase em português sem acento e a
 *    mesma frase com acento custam o dobro uma da outra.
 *
 * 2. **A concatenação.** Passando de um segmento, cada pedaço perde 7
 *    caracteres para o cabeçalho que remonta a mensagem no aparelho: 153 no
 *    GSM-7 e 67 no UCS-2. Por isso 161 caracteres custam 2 segmentos, e 306
 *    ainda custam 2, mas 307 custam 3.
 *
 * Errar isso não dá erro em lugar nenhum: a mensagem sai e a fatura vem o
 * dobro. É por isso que a tela precisa mostrar o número ANTES do disparo.
 */

/** Caracteres de 1 byte no GSM-03.38 (alfabeto básico). */
const GSM_BASICO =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

/**
 * Caracteres que existem no GSM mas custam 2 posições (escape + símbolo).
 * O "€" é o que mais aparece na prática; os colchetes vêm de texto colado.
 */
const GSM_ESTENDIDO = "^{}\\[~]|€";

const LIMITE_GSM_UNICO = 160;
const LIMITE_GSM_CONCATENADO = 153;
const LIMITE_UCS2_UNICO = 70;
const LIMITE_UCS2_CONCATENADO = 67;

export interface ContagemSms {
  /** GSM-7 ou UCS-2 — o que o provedor vai usar */
  alfabeto: "gsm" | "unicode";
  /** posições ocupadas (um caractere estendido conta 2) */
  caracteres: number;
  /** segmentos cobrados */
  segmentos: number;
  /** quanto ainda cabe sem estourar para o próximo segmento */
  restanteNoSegmento: number;
  /**
   * Caracteres fora do GSM encontrados, sem repetir. É o que permite à tela
   * dizer "tire o ç e a mensagem custa metade" em vez de só mostrar o dobro
   * do preço sem explicação.
   */
  forcaramUnicode: string[];
}

export const contarSms = (texto: string): ContagemSms => {
  const conteudo = texto || "";

  const forcaramUnicode: string[] = [];
  let caracteres = 0;

  // `Array.from` e não split(""): emoji e outros caracteres fora do plano
  // básico ocupam duas posições em JS, e contá-las separadas inflaria a conta
  // e ainda classificaria metade de um emoji como caractere desconhecido.
  for (const ch of Array.from(conteudo)) {
    if (GSM_BASICO.includes(ch)) {
      caracteres += 1;
    } else if (GSM_ESTENDIDO.includes(ch)) {
      caracteres += 2;
    } else {
      caracteres += 1;
      if (!forcaramUnicode.includes(ch)) forcaramUnicode.push(ch);
    }
  }

  const unicode = forcaramUnicode.length > 0;

  // Em UCS-2 o conceito de "caractere estendido" não existe: tudo custa 1
  // posição de 2 bytes. Recontar evita cobrar o "€" em dobro sem motivo.
  if (unicode) {
    caracteres = Array.from(conteudo).length;
  }

  const limiteUnico = unicode ? LIMITE_UCS2_UNICO : LIMITE_GSM_UNICO;
  const limiteConcatenado = unicode
    ? LIMITE_UCS2_CONCATENADO
    : LIMITE_GSM_CONCATENADO;

  // Mensagem vazia é 0 segmentos, não 1: o custo estimado de uma campanha sem
  // texto tem de ser zero, senão a tela promete cobrança de nada.
  let segmentos: number;
  if (caracteres === 0) {
    segmentos = 0;
  } else if (caracteres <= limiteUnico) {
    segmentos = 1;
  } else {
    segmentos = Math.ceil(caracteres / limiteConcatenado);
  }

  const capacidade =
    segmentos === 0
      ? limiteUnico
      : segmentos === 1
      ? limiteUnico
      : segmentos * limiteConcatenado;

  return {
    alfabeto: unicode ? "unicode" : "gsm",
    caracteres,
    segmentos,
    restanteNoSegmento: Math.max(0, capacidade - caracteres),
    forcaramUnicode
  };
};

export default contarSms;
