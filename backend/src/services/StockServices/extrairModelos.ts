import { semAcento } from "../../helpers/buscaSemAcento";

/*
 * Extrai do NOME de uma peça os modelos de aparelho que ela serve.
 *
 * "FRONTAL NOTE 11 4G - NOTE 11S - NOTE 12S S/ ARO INCELL"
 *   → { modelos: ["NOTE 11 4G", "NOTE 11S", "NOTE 12S"], confianca: "alta" }
 *
 * ## Por que heurística, e não IA
 *
 * Isto roda dentro do cadastro e da importação de planilha — caminho síncrono,
 * sem rede. Os nomes de catálogo de distribuidora seguem um padrão rígido
 * (PEÇA + modelos separados por "/" ou "-" + qualidade), e o que a heurística
 * não entender sai com `confianca: "baixa"` para revisão humana — nunca entra
 * como certeza. Errar para o lado do "não sei" é barato; errar para o lado do
 * "serve" faria o agente cotar peça errada, que é o defeito que este módulo
 * existe para matar.
 *
 * ## O que NÃO é modelo
 *
 * Qualidade (INCELL, OLED, ORI CHINA...), aro (S/ARO, C/ARO), cor e código de
 * fabricante de bateria (BN5M) descrevem a PEÇA, não o aparelho. Eles são
 * removidos antes da quebra em segmentos — deixá-los viraria "modelo" que
 * nenhum cliente pede.
 */

export type ConfiancaDaExtracao = "alta" | "baixa";

export interface ExtracaoDeModelos {
  modelos: string[];
  confianca: ConfiancaDaExtracao;
}

/** Tipos de peça no início do nome, do mais longo para o mais curto. */
const TIPOS_DE_PECA = [
  "CAMERA FRONTAL",
  "CAMERA TRASEIRA",
  "LENTE DA CAMERA",
  "LENTE CAMERA",
  "FLEX SUB DE CARGA",
  "FLEX SUB CARGA",
  "FLEX DE CARGA",
  "FLEX POWER",
  "FLEX BOTAO POWER",
  "PLACA DE CARGA",
  "CONECTOR DE CARGA",
  "LEITOR BIOMETRICO",
  "ALTO FALANTE",
  "TAMPA TRASEIRA",
  "VIDRO TRASEIRO",
  "PELICULA 3D",
  "PELICULA",
  "FRONTAL",
  "DISPLAY",
  "TELA",
  "TOUCH",
  "BATERIA",
  "SUBPLACA",
  "CONECTOR",
  "BIOMETRIA",
  "AURICULAR",
  "CARCACA",
  "CHASSI",
  "TAMPA",
  "LENTE",
  "CAMERA",
  "VIDRO",
  "FLEX",
  "DOCK",
  "ARO"
];

/** Atributos da peça (qualidade, aro, acabamento) — nunca são modelo. */
const ATRIBUTOS = new Set([
  "INCELL",
  "INCEL",
  "OLED",
  "AMOLED",
  "LCD",
  "ORI",
  "ORIG",
  "ORIGINAL",
  "CHINA",
  "NACIONAL",
  "PARALELA",
  "PARALELO",
  "VIVID",
  "HD",
  "FULL",
  "PREMIUM",
  "GOLD",
  "DIAMONDS",
  "MECHANIC",
  "CHEVAL",
  "KBS",
  "ZL",
  "QL",
  "DR",
  "S/ARO",
  "C/ARO",
  "SEM",
  "COM",
  "ARO",
  "S",
  "C",
  "PRETO",
  "PRETA",
  "BRANCO",
  "BRANCA",
  "AZUL",
  "VERDE",
  "VERMELHO",
  "VERMELHA",
  "DOURADO",
  "DOURADA",
  "ROSA",
  "ROXO",
  "CINZA",
  "GRAFITE",
  "PRATA",
  "LILAS",
  "CLARO",
  "ESCURO",
  "PROMOCAO",
  "PROMO",
  "OFERTA",
  "TURBO",
  "PEQUENO",
  "GRANDE",
  "MEDIO",
  "DEJI",
  "UN",
  "UNIDADE",
  "KIT",
  "PAR"
]);

/**
 * Famílias de aparelho SEM número no nome ("One Fusion", "Moto Edge",
 * "iPhone XR"): a exigência de dígito não vale para segmento que começa por
 * uma delas — senão o catálogo Motorola inteiro cairia em revisão.
 */
const FAMILIAS_SEM_NUMERO = new Set([
  "IPHONE",
  "MOTO",
  "MOTOROLA",
  "ONE",
  "EDGE",
  "GALAXY",
  "REDMI",
  "POCO",
  "XPERIA",
  "ZENFONE"
]);

/**
 * Acessório genérico: quando o nome começa por um destes e a extração não
 * acha modelo de aparelho, a resposta é `[]` com confiança ALTA — "não é peça
 * de modelo específico" é resposta, não falha. "PELICULA IPHONE 12" continua
 * extraindo o modelo normalmente.
 */
const ACESSORIOS_GENERICOS = new Set([
  "CABO",
  "FONTE",
  "CARREGADOR",
  "PELICULA",
  "PROTETOR",
  "ADAPTADOR",
  "SUPORTE",
  "FERRAMENTA",
  "PINCA",
  "ESTILETE",
  "COLA",
  "FITA",
  "ALCOOL",
  "MAQUINA",
  "CAIXA",
  "FONE",
  "ESPATULA",
  "VENTOSA",
  "SEPARADORA",
  "MULTIMETRO",
  "ESCOVA",
  "PONTA",
  "CHAVE",
  "CHIP",
  "CAPA",
  "KIT",
  "SOLDA",
  "ESTANHO",
  "FLUXO",
  "LUPA",
  "MICROSCOPIO",
  "BASE",
  "ALICATE",
  "TESOURA"
]);

/** Códigos de célula de bateria (BN5M, BM4Y, EB-BA325...) — fabricante, não aparelho. */
const CODIGO_DE_BATERIA = /^(BN|BM|BL|EB|HB)[-A-Z0-9]{2,}$/;

/** Sufixos de conectividade: sub-variante do MESMO modelo, não outro modelo. */
const SUFIXOS_DE_VARIANTE = new Set(["4G", "5G", "3G"]);

const normalizar = (texto: string): string =>
  semAcento(String(texto || ""))
    .toUpperCase()
    // Parêntese é anotação de cadastro — código interno "(622)", lista
    // "(585 - 586 - 587)" — nunca modelo. Sai inteiro, senão os códigos
    // virariam "modelos" fantasmas na quebra por hífen.
    .replace(/\([^)]*\)/g, " ")
    .replace(/\*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Tipos de peça de UMA palavra, para filtrar no nível de token: em "BN5M
 * BATERIA NOTE 12", o código de célula vem ANTES do tipo, e o strip de
 * prefixo não alcança o "BATERIA" — token a token alcança.
 */
const TIPOS_SOLTOS = new Set(TIPOS_DE_PECA.filter(t => !t.includes(" ")));

const ehAtributo = (token: string): boolean =>
  ATRIBUTOS.has(token) ||
  TIPOS_SOLTOS.has(token) ||
  CODIGO_DE_BATERIA.test(token);

/**
 * Remove S/ARO, C/ ARO, SEM ARO, COM ARO em qualquer grafia — o "/" deles
 * NÃO é separador de modelos, e sem esta limpeza a quebra por "/" os partiria
 * em tokens soltos.
 */
const semAro = (texto: string): string =>
  texto.replace(/\b[SC]\s*\/\s*ARO\b/g, " ").replace(/\b(SEM|COM)\s+ARO\b/g, " ");

const semTipoDePeca = (texto: string): string => {
  let resto = texto;
  let mudou = true;

  // Em laço: "CAMERA FRONTAL NOTE 12" tira "CAMERA FRONTAL" de uma vez, mas
  // "FRONTAL TELA A13" (cadastro redundante) precisa de duas passadas.
  while (mudou) {
    mudou = false;
    for (const tipo of TIPOS_DE_PECA) {
      if (resto === tipo || resto.startsWith(`${tipo} `)) {
        resto = resto.slice(tipo.length).trim();
        mudou = true;
        break;
      }
    }
  }

  return resto;
};

const limparSegmento = (segmento: string): string =>
  segmento
    .split(" ")
    .map(token => token.replace(/^-+|-+$/g, "")) // "XR-" colado no hífen
    .filter(token => token && !ehAtributo(token))
    .join(" ")
    .trim();

/** O prefixo alfabético antes do primeiro número: "NOTE 12 PRO" → "NOTE". */
const familiaDe = (modelo: string): string => {
  const m = modelo.match(/^([A-Z][A-Z ]*?)\s+\d/);
  return m ? m[1].trim() : "";
};

export const extrairModelos = (nome: string): ExtracaoDeModelos => {
  const limpo = semAro(normalizar(nome));

  if (!limpo) return { modelos: [], confianca: "baixa" };

  const corpo = semTipoDePeca(limpo);

  // O nome era SÓ o tipo de peça ("PELICULA", "CABO TIPO C" cai adiante):
  // item genérico, sem modelo — e isso é resposta, não falha.
  if (!corpo) return { modelos: [], confianca: "alta" };

  const segmentos = corpo
    .split(/\s*[/,]\s*|\s+-\s+|(?<=\S)-(?=\S)/)
    .map(limparSegmento)
    .filter(Boolean);

  const modelos: string[] = [];
  let suspeito = false;

  for (const segmento of segmentos) {
    // Sobrou só atributo/tipo de peça depois da limpeza? Não é modelo.
    const soTipo = semTipoDePeca(segmento) === "";
    if (soTipo) continue;

    let modelo = segmento;

    /*
     * Herança de família: em "NOTE 11 - 11 4G - NOTE 12S", o segundo segmento
     * "11 4G" é abreviação de "NOTE 11 4G". Segmento que começa em número
     * herda o prefixo alfabético do modelo anterior.
     */
    if (/^\d/.test(modelo) && modelos.length) {
      const familia = familiaDe(modelos[modelos.length - 1]);
      if (familia) modelo = `${familia} ${modelo}`;
      else suspeito = true;
    }

    /*
     * Modelo sem nenhum dígito ("PRO", "MAX" soltos, resto de limpeza) é
     * sinal de nome fora do padrão — vai para revisão, não para o banco.
     * Exceção: família sabidamente sem número ("ONE FUSION", "MOTO EDGE",
     * "IPHONE XR"), reconhecida pelo primeiro token + pelo menos um segundo.
     */
    if (!/\d/.test(modelo)) {
      const tokens = modelo.split(" ");
      const familiaConhecida =
        tokens.length >= 2 && FAMILIAS_SEM_NUMERO.has(tokens[0]);

      if (!familiaConhecida) {
        suspeito = true;
        continue;
      }
    }

    if (!modelos.includes(modelo)) modelos.push(modelo);
  }

  const generico = ACESSORIOS_GENERICOS.has(limpo.split(" ")[0]);

  /*
   * Nome de acessório genérico: só sobrevive "modelo" que comece por família
   * conhecida de aparelho — o resto é código do próprio acessório ("KD-306",
   * "TC30"), que viraria modelo fantasma. Lista vazia aqui é resposta boa
   * ("não é peça de modelo específico"), não revisão.
   */
  if (generico) {
    const plausiveis = modelos.filter(m =>
      FAMILIAS_SEM_NUMERO.has(m.split(" ")[0])
    );
    return { modelos: plausiveis, confianca: "alta" };
  }

  if (!modelos.length) return { modelos: [], confianca: "baixa" };

  return { modelos, confianca: suspeito ? "baixa" : "alta" };
};

/**
 * O modelo PEDIDO é atendido por um modelo da lista da peça?
 *
 * Regra: os tokens do item começam exatamente pelos tokens do pedido, e o que
 * sobrar só pode ser sufixo de conectividade. Assim "NOTE 12 4G" serve para o
 * pedido "NOTE 12" (a variante 4G/5G o agente pergunta em separado), mas
 * "NOTE 12S" e "NOTE 12 PRO" NÃO servem — token diferente é aparelho
 * diferente, que é exatamente a confusão que derrubou o gpt-4.1-mini.
 */
export const modeloServe = (pedido: string, doItem: string): boolean => {
  const a = normalizar(pedido).split(" ").filter(Boolean);
  const b = normalizar(doItem).split(" ").filter(Boolean);

  if (!a.length || a.length > b.length) return false;

  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }

  return b.slice(a.length).every(token => SUFIXOS_DE_VARIANTE.has(token));
};

/** A peça serve o modelo pedido? (qualquer um da lista) */
export const pecaServeModelo = (
  pedido: string,
  modelosDaPeca: string[] | null | undefined
): boolean | null => {
  // Sem lista extraída não há como afirmar nem negar — o chamador decide o
  // que fazer com "não sei" (hoje: cai no comportamento antigo, por nome).
  if (!Array.isArray(modelosDaPeca) || !modelosDaPeca.length) return null;

  return modelosDaPeca.some(m => modeloServe(pedido, m));
};
