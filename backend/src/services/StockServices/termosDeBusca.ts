import { semAcento } from "../../helpers/buscaSemAcento";

/**
 * O que o cliente chama de uma coisa e o cadastro chama de outra.
 *
 * ## O caso que obrigou isto a existir (2026-09-15)
 *
 * A Alfa Distribuidora (empresa 33) tem **274 produtos na categoria
 * "CONECTOR DE CARGA"**, todos cadastrados como `C-C FLEX <modelo>` ou
 * `C/C FLEX <modelo>` — é assim que o Nex exporta. A palavra "dock" não
 * aparece em NENHUM dos 2.446 produtos dela. E é assim que os clientes pedem,
 * medido nas mensagens recebidas em 60 dias, na base inteira:
 *
 * | como o cliente escreve | mensagens |
 * |---|---|
 * | conector de carga | 163 |
 * | **dock** | **131** |
 * | flex de carga | 67 |
 * | doc de carga | 61 |
 * | c/c | 14 |
 * | c-c | 4 |
 *
 * "dock de carga" na tela achava zero — com 274 peças na prateleira — e o
 * agente de IA responderia "não temos" pela mesma busca.
 *
 * ## Cada linha é UM grupo: qualquer variante na busca vale por todas
 *
 * Quem digita "dock" recebe também o que está cadastrado como "C-C", "C/C",
 * "CONECTOR DE CARGA" e "FLEX DE CARGA"; quem digita "conector de carga"
 * recebe o "DOCK DE CARGA IPHONE 11" da Tupã. A busca continua exigindo as
 * OUTRAS palavras: "dock iphone 11" só traz conector de carga de iPhone 11.
 *
 * ## Por que NÃO é o `GRUPOS` do `extrairModelos`
 *
 * Aquela lista responde "é a mesma peça?" para o `exactPart`, e ali agrupar
 * demais é inofensivo — erra para o lado permissivo. Aqui cada variante vira
 * um `LIKE '%…%'`, e agrupar demais POLUI: "tela" expandido para "frontal"
 * traria "CAMERA FRONTAL" na busca de tela, que é exatamente o defeito que o
 * `exactPart` foi criado para corrigir. Por isso esta lista é menor e cada
 * variante é segura como substring. Quando as duas listas falarem da mesma
 * peça, as variantes daqui devem estar lá também — o teste confere.
 *
 * ## Tudo em minúsculo e sem acento
 *
 * É a forma em que a comparação acontece (`helpers/buscaSemAcento`): o termo
 * digitado e a coluna do banco passam pelo mesmo mapa antes do `LIKE`.
 */
export const SINONIMOS_DE_BUSCA: string[][] = [
  [
    "conector de carga",
    "dock de carga",
    "doc de carga",
    "flex de carga",
    "placa de carga",
    "dock",
    "doc",
    "c-c",
    "c/c",
    /*
     * "CONECTOR <modelo>", sem "de carga": é como a Km Multi (102, 314 itens)
     * e o Rei do Celular (87) cadastram. Sem a forma curta, "conector de
     * carga a54" exigia "conector de carga" no nome e achava zero (2026-12-02).
     * O `exactPart` já tratava "CONECTOR" como CARGA.
     */
    "conector"
  ],
  /*
   * O cadastro ABREVIA, e a forma curta é substring da longa — então a busca
   * pela palavra inteira só precisa aprender a curta. Medido na Alfa (2.446
   * itens): "BAT" em 238, "IPH" em 133 (contra 303 "IPHONE"), e "SAM" em
   * **575** contra 152 "SAMSUNG" — quem busca "samsung" ali via um quarto do
   * que a loja tem. Na Tupã as abreviações não aparecem, e não custam nada.
   */
  /*
   * Tampa de vidro de trás (back glass): o cliente pede "tela traseira" / "tela
   * de trás", o catálogo escreve "TAMPA" ou "VIDRO TRASEIRO". Sem isto, "tela
   * traseira iphone 13" exigia "tela" E "traseira" no nome e não achava a
   * "Tampa iPhone 13" — caso real Rei do Celular 04/11 (lead Darlan): a peça
   * estava a R$ 400 na prateleira e o agente transferiu por não achar preço.
   *
   * Só formas específicas (de 2+ palavras ou a própria "tampa"): "traseira"
   * sozinha traria "CAMERA TRASEIRA", exatamente a poluição que a lista evita —
   * e quem separa tela × tampa é o `exactPart` (GRUPOS.TAMPA). A "tela" da
   * FRENTE não é afetada: ela é palavra solta, nunca a frase "tela traseira".
   */
  [
    "tela traseira",
    "tela de tras",
    "tela de traz",
    "tampa traseira",
    "tampa de vidro",
    "vidro traseiro",
    "tampa"
  ],
  ["bateria", "bat"],
  /*
   * "=ios" é PALAVRA INTEIRA, não pedaço: "ios" está dentro de "acessórios",
   * e como substring "iphone" passaria a trazer acessório de tudo. Na Tupã os
   * carregadores de iPhone são "CARREGADOR KAIDI IOS 3.0", "CARREGADOR TURBO
   * IOS" — sem esta variante nenhum aparecia na busca por "iphone".
   */
  ["iphone", "iph", "=ios"],
  ["samsung", "sam"]
];

/*
 * Palavras de ligação: "carregador PARA iphone". A busca exige TODAS as
 * palavras, e quase nenhum cadastro tem "para" no nome — medido na Tupã em
 * 2026-09-24, "carregador para iphone" achava 1 produto e "carregador iphone"
 * achava 5. Elas são descartadas DEPOIS das frases de sinônimo, então "dock
 * de carga" continua sendo uma frase só.
 *
 * O que NÃO está aqui, de propósito: "pro", "max", "plus", "mini", "c" — são
 * modelo ("iPhone 11 PRO", "tipo C"), e descartá-los mudaria a peça.
 */
export const PALAVRAS_DE_LIGACAO = new Set([
  "para",
  "pra",
  "p/",
  "de",
  "do",
  "da",
  "dos",
  "das",
  "com",
  "c/",
  "sem",
  "e",
  "o",
  "a",
  "os",
  "as",
  "um",
  "uma",
  "no",
  "na",
  "nos",
  "nas",
  "em"
]);

/*
 * Variante marcada com "=" casa só no COMEÇO de palavra. O `LIKE` não tem
 * fronteira de palavra, então ela vira os começos possíveis: início do campo,
 * depois de espaço, barra, hífen, parêntese ou aspas (a lista de modelos é
 * JSON em texto).
 */
export const padroesDaVariante = (variante: string): string[] => {
  if (!variante.startsWith("=")) return [`%${variante}%`];
  const palavra = variante.slice(1);
  return [
    `${palavra}%`,
    ...[" ", "/", "-", "(", '"'].map(antes => `%${antes}${palavra}%`)
  ];
};

interface FraseDeSinonimo {
  palavras: string[];
  variantes: string[];
}

/*
 * Cada variante vira uma frase reconhecível na busca, da mais longa para a
 * mais curta: "dock de carga" tem de ganhar de "dock", senão o "de carga"
 * sobraria como duas palavras soltas exigidas à parte — e "de" casa com quase
 * qualquer coisa, mas "carga" barraria o "C-C FLEX", que não a tem no nome.
 */
const FRASES: FraseDeSinonimo[] = SINONIMOS_DE_BUSCA.flatMap(grupo => {
  const variantes = grupo.map(v => semAcento(v));
  return variantes
    // A variante de palavra inteira não é digitada com o "=": quem busca
    // "ios" tem de cair no grupo também.
    .map(v => ({ palavras: v.replace(/^=/, "").split(" "), variantes }));
}).sort((a, b) => b.palavras.length - a.palavras.length);

/**
 * Quebra o que foi digitado em termos, cada um com as variantes que valem
 * por ele. Termo comum vira `["palavra"]`; termo (ou frase) com sinônimo vira
 * a lista inteira do grupo.
 *
 * Todos os termos devolvidos precisam bater (AND); dentro de um termo, basta
 * uma variante (OR). Já sai minúsculo e sem acento.
 */
export const termosDeBusca = (q: string): string[][] => {
  const palavras = semAcento(q)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const termos: string[][] = [];
  let i = 0;

  while (i < palavras.length) {
    const frase = FRASES.find(f =>
      f.palavras.every((p, k) => palavras[i + k] === p)
    );

    if (frase) {
      termos.push(frase.variantes);
      i += frase.palavras.length;
    } else {
      if (!PALAVRAS_DE_LIGACAO.has(palavras[i])) termos.push([palavras[i]]);
      i += 1;
    }
  }

  /*
   * Só palavra de ligação ("de") não vira busca vazia: aí ela é o que a
   * pessoa quis procurar, e devolver "informe o que buscar" seria errado.
   */
  if (!termos.length && palavras.length) {
    return palavras.map(p => [p]);
  }

  return termos;
};
