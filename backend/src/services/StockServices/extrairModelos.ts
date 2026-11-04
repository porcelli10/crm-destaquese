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
  // Os nomes do Nex da Alfa (2026-09-15): "DOCK CARGA INFINIX 8I" e, antes
  // da renomeação, "C-C FLEX IPH 11" / "C-C SOLTO LG K9". Sem estes, "DOCK"
  // era tirado e sobrava "CARGA INFINIX 8I" como modelo.
  "DOCK DE CARGA",
  "DOCK CARGA",
  "DOC DE CARGA",
  "DOC CARGA",
  "C-C FLEX",
  "C/C FLEX",
  "C-C SOLTO",
  "C/C SOLTO",
  "C-C",
  "C/C",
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
  // "TELA TRASEIRA"/"TELA DE TRAS"/"TELA DE TRAZ" é como o cliente chama a
  // tampa de vidro de trás (back glass) — caso real Rei do Celular 04/11 (lead
  // Darlan, iPhone 13). Precisa vir ANTES de "FRONTAL"/"TELA", senão o strip
  // tiraria só "TELA" e sobraria "TRASEIRA" como falso modelo. Ver GRUPOS.TAMPA.
  "TELA TRASEIRA",
  "TELA DE TRAS",
  "TELA DE TRAZ",
  "TAMPA DE VIDRO",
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
  // "DOCK CARGA CARGA 9A=9C" — o Nex repete a palavra; sozinha ela nunca é
  // modelo.
  "CARGA",
  // "DOCK CARGA SOLTO LG K9": o conector sem flex. Descreve a peça.
  "SOLTO",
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

/**
 * MARCAS que o cliente fala e o catálogo quase nunca escreve ("Moto Edge 30
 * Neo" contra "EDGE 30 NEO"; "Samsung A16" contra "A16 4G"). Só valem como
 * prefixo descartável, e só depois de a comparação estrita já ter falhado.
 *
 * Ficam de fora as FAMÍLIAS que identificam o aparelho — EDGE, ONE, IPHONE,
 * REDMI, POCO, NOTE: descartá-las trocaria de aparelho, que é o defeito que o
 * `modeloServe` existe para impedir. GALAXY entra porque no catálogo destas
 * lojas ela é ornamento ("FRONTAL A16 4G", nunca "GALAXY A16") — e o descarte
 * é SIMÉTRICO, então "GALAXY WIN" continua não servindo um pedido "GALAXY A16".
 */
const MARCAS = new Set([
  "MOTO",
  "MOTOROLA",
  "SAMSUNG",
  "GALAXY",
  "APPLE",
  "XIAOMI",
  "ASUS",
  "LG",
  "LENOVO",
  "NOKIA",
  "INFINIX",
  "REALME",
  "HUAWEI",
  "SONY",
  "TCL",
  "ZTE",
  "POSITIVO",
  "MULTILASER"
]);

/**
 * Tira os tokens de MARCA do começo. Nunca esvazia: pedido que é só marca
 * ("samsung") volta inteiro, e aí a comparação falha como deve — "samsung"
 * não é aparelho nenhum.
 */
const semMarca = (tokens: string[]): string[] => {
  let i = 0;
  while (i < tokens.length - 1 && MARCAS.has(tokens[i])) i += 1;
  return i > 0 ? tokens.slice(i) : tokens;
};

/**
 * Grafia de catálogo "IPHONE 8G" / "7G" / "6G" (Nex, MLC): o "G" colado no
 * número NÃO é banda, é jeito antigo de escrever o modelo. Sem esta limpeza
 * "iPhone 8" (como o cliente e o agente falam) nunca casava com "IPHONE 8G" e
 * o `exactModel` negava a frontal que estava na prateleira — caso real Tigre
 * 11/09 e 23/09/2026 (leads …4764 e …4751), respondidos na mão pela equipe.
 * Só vale COLADO ao número que vem logo após IPHONE: "IPHONE 12 5G" (banda
 * separada) não é tocado. Aplica-se aos dois lados da comparação.
 */
const semGDeIphone = (texto: string): string =>
  texto.replace(/\bIPHONE (\d{1,2})G\b/g, "IPHONE $1");

const normalizar = (texto: string): string =>
  semGDeIphone(
  semAcento(String(texto || ""))
    .toUpperCase()
    // Parêntese é anotação de cadastro — código interno "(622)", lista
    // "(585 - 586 - 587)" — nunca modelo. Sai inteiro, senão os códigos
    // virariam "modelos" fantasmas na quebra por hífen.
    .replace(/\([^)]*\)/g, " ")
    .replace(/\*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  );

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
 *
 * ## A MARCA na frente não pode reprovar a peça certa (2026-08-25)
 *
 * O agente manda o modelo como o cliente falou, e o cliente fala com marca.
 * "MOTO EDGE 30 NEO" contra a lista ["EDGE 30 NEO"] reprovava por excesso de
 * token, e o CRM negava a própria placa de carga do aparelho — caso real do
 * lead 5519981181861, com a peça na prateleira a R$ 25. Por isso, SÓ quando a
 * comparação estrita falha, tenta-se de novo sem os prefixos de marca dos dois
 * lados. O descarte é simétrico e não alcança família ("EDGE", "ONE",
 * "IPHONE"), então Note 12 × Note 12S e iPhone 12 × 12 mini seguem barrados.
 */
export const modeloServe = (pedido: string, doItem: string): boolean => {
  const a = normalizar(pedido).split(" ").filter(Boolean);
  const b = normalizar(doItem).split(" ").filter(Boolean);

  const comeca = (pedidoTokens: string[], itemTokens: string[]): boolean => {
    if (!pedidoTokens.length || pedidoTokens.length > itemTokens.length) {
      return false;
    }

    for (let i = 0; i < pedidoTokens.length; i += 1) {
      if (pedidoTokens[i] !== itemTokens[i]) return false;
    }

    return itemTokens
      .slice(pedidoTokens.length)
      .every(token => SUFIXOS_DE_VARIANTE.has(token));
  };

  if (comeca(a, b)) return true;

  const semA = semMarca(a);
  const semB = semMarca(b);

  // Nada foi descartado: repetir seria a mesma comparação.
  if (semA.length === a.length && semB.length === b.length) return false;

  return comeca(semA, semB);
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

/*
 * ─── TIPO DE PEÇA ────────────────────────────────────────────────────────────
 *
 * O `exactModel` responde pelo APARELHO; isto responde pela PEÇA. Sem os dois,
 * peça errada do aparelho certo passa como se servisse: em 24/08/2026 o
 * cliente pediu "tela do J8", a busca casou "CAMERA FRONTAL SAMSUNG J8"
 * (porque "FRONTAL" está dentro de "CAMERA FRONTAL") e o `exactModel` ainda
 * confirmou — o aparelho era o J8 mesmo. A atendente teve de entrar na
 * conversa e refazer a cotação.
 *
 * O grupo é o que a LOJA trata como a mesma peça, não o que é fisicamente
 * igual: quem pede "dock", "sub" ou "conector de carga" quer a plaquinha de
 * carga, e o catálogo escreve "PLACA DE CARGA". Agrupar erra para o lado
 * permissivo (segue como hoje); separar é que muda resposta, e só onde a loja
 * separa de verdade — tela × câmera, câmera × lente.
 */
export const GRUPOS: Record<string, string[]> = {
  TELA: ["TELA", "FRONTAL", "DISPLAY", "TOUCH"],
  CAMERA: ["CAMERA FRONTAL", "CAMERA TRASEIRA", "CAMERA"],
  LENTE: ["LENTE DA CAMERA", "LENTE CAMERA", "LENTE"],
  CARGA: [
    "PLACA DE CARGA",
    "CONECTOR DE CARGA",
    "FLEX DE CARGA",
    "FLEX SUB DE CARGA",
    "FLEX SUB CARGA",
    "SUBPLACA",
    // "DOC DE CARGA" é como o cliente escreve (61 mensagens em 60 dias);
    // "C-C"/"C/C" é como o Nex exporta o conector de carga da Alfa (288
    // itens). Sem eles, "dock de carga" contra "C-C FLEX IPH 11" era "não
    // sei" — e a busca (`termosDeBusca`) nem os alcançava.
    "DOCK DE CARGA",
    "DOC DE CARGA",
    "DOCK",
    "DOC",
    "C-C",
    "C/C",
    "SUB",
    "CONECTOR"
  ],
  BATERIA: ["BATERIA", "PILHA"],
  // "TELA TRASEIRA"/"TELA DE TRAS"/"TELA DE TRAZ": o cliente chama a tampa de
  // vidro de trás de "tela traseira" — é a TRASEIRA, não a TELA (frente). Sem
  // isto, `tipoDePeca("tela traseira")` casava o prefixo "TELA" e classificava
  // como tela da frente, então a Tampa achada na busca era cortada por
  // `exactPart` (caso Rei do Celular 04/11, lead Darlan, iPhone 13). As frases
  // ganham de "TELA" porque `FRASES_DE_PECA` ordena da mais longa para a curta.
  TAMPA: [
    "TAMPA TRASEIRA",
    "TAMPA DE VIDRO",
    "TAMPA",
    "VIDRO TRASEIRO",
    "VIDRO",
    "TELA TRASEIRA",
    "TELA DE TRAS",
    "TELA DE TRAZ"
  ],
  PELICULA: ["PELICULA 3D", "PELICULA"],
  BIOMETRIA: ["LEITOR BIOMETRICO", "BIOMETRIA"],
  "FLEX POWER": ["FLEX BOTAO POWER", "FLEX POWER"],
  "ALTO FALANTE": ["ALTO FALANTE"],
  AURICULAR: ["AURICULAR"],
  CARCACA: ["CARCACA", "CHASSI"],
  ARO: ["ARO"]
};

/*
 * Frases do mais longo para o mais curto: "CAMERA FRONTAL" tem de ganhar de
 * "CAMERA", senão a câmera cairia no grupo errado — que é o bug inteiro.
 * Ordenado em tempo de carga para não depender da ordem em que alguém escreveu
 * a lista acima.
 *
 * "FLEX" e "PLACA" sozinhos ficam de FORA de propósito: são ambíguos (flex de
 * carga? de power? do flash?) e viram "não sei", que não bloqueia nada.
 */
const FRASES_DE_PECA: [string, string][] = Object.entries(GRUPOS)
  .flatMap(([grupo, frases]) =>
    frases.map(frase => [frase, grupo] as [string, string])
  )
  .sort((x, y) => y[0].length - x[0].length);

/** O grupo de peça que este texto (nome de item ou pedido do cliente) nomeia. */
const tipoDePeca = (texto: string): string | null => {
  const limpo = normalizar(texto);

  if (!limpo) return null;

  const achado = FRASES_DE_PECA.find(
    ([frase]) => limpo === frase || limpo.startsWith(`${frase} `)
  );

  return achado ? achado[1] : null;
};

/**
 * O item é da MESMA peça que o cliente pediu?
 *
 * `null` quando um dos dois lados não nomeia peça reconhecida — mesma regra do
 * `exactModel`: "não sei" nunca pode virar "não serve", senão item de nome
 * fora do padrão sumiria da cotação.
 */
export const pecaServeTipo = (
  pedida: string,
  nomeDoItem: string
): boolean | null => {
  const doPedido = tipoDePeca(pedida);
  const doItem = tipoDePeca(nomeDoItem);

  if (!doPedido || !doItem) return null;

  return doPedido === doItem;
};
