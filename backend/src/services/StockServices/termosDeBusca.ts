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
    "c/c"
  ],
  /*
   * O cadastro ABREVIA, e a forma curta é substring da longa — então a busca
   * pela palavra inteira só precisa aprender a curta. Medido na Alfa (2.446
   * itens): "BAT" em 238, "IPH" em 133 (contra 303 "IPHONE"), e "SAM" em
   * **575** contra 152 "SAMSUNG" — quem busca "samsung" ali via um quarto do
   * que a loja tem. Na Tupã as abreviações não aparecem, e não custam nada.
   */
  ["bateria", "bat"],
  ["iphone", "iph"],
  ["samsung", "sam"]
];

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
  return variantes.map(v => ({ palavras: v.split(" "), variantes }));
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
      termos.push([palavras[i]]);
      i += 1;
    }
  }

  return termos;
};
