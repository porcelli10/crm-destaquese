import axios from "axios";
import { ProdutoExterno } from "./produtoExterno";

/*
 * A tabela de preços e a de prazos do Portal VIRABC (2026-11-11, empresa 91).
 *
 * Não é um catálogo de peças com saldo: é a TABELA DE PREÇOS DE SERVIÇO da
 * loja, por modelo ("CONECTOR DE CARGA" no "iPhone XS" = R$ 390). Cada item
 * vira um produto do tipo SERVIÇO — sempre disponível, sem saldo —, que é o
 * que a busca do agente (`/api/products/search`) devolve com o preço.
 *
 * Duas chamadas GET, sem parâmetros, cada uma com o PRÓPRIO token
 * (`Authorization: Bearer <token>`). Respostas medidas em 2026-11-11:
 *
 *   crm-precos.php → { currency, items: [{ id, category, model, service,
 *                      priceCents, display }] }    1.676 itens, ids únicos
 *   crm-prazos.php → { revision, updatedAt, items: [{ id, equipment, model,
 *                      service, amount, unit, duration? }] }    51 itens
 *
 * - `priceCents` é em CENTAVOS; nulo quando a loja escreveu outra coisa no
 *   lugar ("CONSULTAR", "NÃO TEM", "Sem estoque"), que vai em `display`. Por
 *   decisão do Fabio esses itens ficam ATIVOS, sem preço, e o texto vai ao
 *   agente (`textoDoPreco`).
 * - A tabela de prazos é GENÉRICA (por tipo de aparelho e serviço, "conforme
 *   o equipamento"), e os nomes não batem com os da tabela de preços. O
 *   casamento é por uma tabela de REGRAS explícita (`REGRAS_DE_PRAZO`), não
 *   por semelhança de texto: onde não há regra, o item fica SEM prazo, que é
 *   melhor do que o agente afirmar um prazo de outro serviço.
 */

export const BASE_VIRABC = "https://portal.virabctecnologia.com.br";
export const CAMINHO_PRECOS = "/api/crm-precos.php";
export const CAMINHO_PRAZOS = "/api/crm-prazos.php";

export interface ItemDePreco {
  id?: unknown;
  category?: unknown;
  model?: unknown;
  service?: unknown;
  priceCents?: unknown;
  display?: unknown;
}

export interface ItemDePrazo {
  id?: unknown;
  equipment?: unknown;
  model?: unknown;
  service?: unknown;
  amount?: unknown;
  unit?: unknown;
  duration?: unknown;
}

const texto = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim();

/** Comparação: sem acento, sem caixa, espaço único. */
export const normalizar = (v: unknown): string =>
  texto(v)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();

/* ---------------------------------------------------------------------------
 * O prazo
 * ------------------------------------------------------------------------- */

const UNIDADES: Record<string, [string, string]> = {
  minutes: ["minuto", "minutos"],
  minute: ["minuto", "minutos"],
  hours: ["hora", "horas"],
  hour: ["hora", "horas"],
  days: ["dia", "dias"],
  day: ["dia", "dias"],
  weeks: ["semana", "semanas"],
  week: ["semana", "semanas"]
};

/**
 * O prazo em português. `duration` vence quando vem (a doc da VIRABC diz que é
 * o campo de exibição); sem ele, `amount` + `unit` ("2 horas"). Unidade que não
 * conhecemos dá `null` — nunca um "2 fortnights" na frase do agente.
 */
export const textoDoPrazo = (z: ItemDePrazo): string | null => {
  const pronto = texto(z?.duration);
  if (pronto) return pronto;
  const qtd = Number(z?.amount);
  const nomes = UNIDADES[texto(z?.unit).toLowerCase()];
  if (!Number.isFinite(qtd) || qtd <= 0 || !nomes) return null;
  const n = Number.isInteger(qtd) ? String(qtd) : String(qtd).replace(".", ",");
  return `${n} ${qtd === 1 ? nomes[0] : nomes[1]}`;
};

/** Qual linha da tabela de prazos fala do mesmo tipo de aparelho. */
const GRUPO_POR_CATEGORIA: Record<string, string> = {
  IPHONE: "IPHONE OU IPAD",
  IPAD: "IPHONE OU IPAD",
  "SAMSUNG A & M": "CELULAR OU TABLET ANDROID",
  "SAMSUNG S": "CELULAR OU TABLET ANDROID",
  "TABLETS SAMSUNG": "CELULAR OU TABLET ANDROID",
  "TABLETS LENOVO": "CELULAR OU TABLET ANDROID",
  MOTOROLA: "CELULAR OU TABLET ANDROID",
  "XIAOMI & POCO": "CELULAR OU TABLET ANDROID",
  CELULAR: "CELULAR OU TABLET ANDROID",
  "COMPUTADORES PC": "COMPUTADORES PC",
  NOTEBOOKS: "COMPUTADORES PC",
  "MACBOOK / IMAC": "MACBOOK / IMAC",
  "VIDEO GAME": "VIDEOGAMES"
  // APPLE WATCH, SMARTWATCH SAMSUNG e SERVIÇOS TÉCNICOS GERAIS não têm linha
  // na tabela de prazos: ficam sem prazo.
};

/**
 * Regra = serviço da tabela de PREÇOS (padrão sobre o nome normalizado) →
 * serviço da tabela de PRAZOS (nome normalizado), dentro do mesmo grupo.
 * `para` pode ser função, quando o prazo depende da marca ou do modelo.
 * A primeira regra que casa vence. Sem regra = sem prazo.
 *
 * Ficaram SEM regra, de propósito: VIDRO (laminação? troca? depende), LENTE
 * CAMERA TRASEIRA e VIDRO CAMERA TRASEIRA (não é troca de câmera), iPad
 * "CONECTOR DE CARGA / REPARO DE PLACA" (1 hora ou 3 dias?), memória e
 * formatação "JÁ INCLUI BACKUP", reparo de placa GAMER, e os combos de
 * videogame (limpeza com metal líquido, USB/HDMI + limpeza).
 */
interface Regra {
  de: RegExp;
  para: string | ((item: { categoria: string; modelo: string }) => string | null);
}

const tampaDoIphone = ({ modelo }: { modelo: string }): string | null => {
  const m = modelo.match(/IPHONE\s*(\d{2})/);
  if (!m) return null;
  const n = Number(m[1]);
  if (n >= 11 && n <= 14) return "TAMPA TRASEIRA IPHONE 11/12/13/14";
  if (n >= 15 && n <= 18) return "TAMPA TRASEIRA IPHONE 15/16/17/18";
  return null;
};

const telaAndroid = ({ categoria }: { categoria: string }): string | null => {
  if (categoria.startsWith("SAMSUNG") || categoria === "TABLETS SAMSUNG") {
    return "TROCA DE TELA SAMSUNG";
  }
  if (categoria === "MOTOROLA") return "TROCA DE TELA MOTOROLA";
  if (categoria === "XIAOMI & POCO") return "TROCA DE TELA XIAOMI";
  return null; // Lenovo: não há linha
};

export const REGRAS_DE_PRAZO: Record<string, Regra[]> = {
  "IPHONE OU IPAD": [
    { de: /^(TELA|FRONTAL)\b/, para: "TROCA DE TELA" },
    { de: /^BATERIA\b/, para: "BATERIA" },
    { de: /^CONECTOR DE CARGA$/, para: "CONECTOR DE CARGA" },
    { de: /^TAMPA TRASEIRA$/, para: tampaDoIphone },
    { de: /^CAMERA (FRONTAL|TRASEIRA)$/, para: "TROCA DE CAMERA" },
    { de: /^REPARO (EM|DE) PLACA$/, para: "REPARO DE PLACA" }
  ],
  "CELULAR OU TABLET ANDROID": [
    { de: /^TELA\b/, para: telaAndroid },
    { de: /^BATERIA$/, para: "BATERIA" },
    { de: /^CONECTOR DE CARGA$/, para: "CONECTOR DE CARGA" },
    { de: /^TAMPA TRASEIRA$/, para: "TAMPA TRASEIRA" },
    { de: /^FORMATACAO SIMPLES$/, para: "FORMATACAO SIMPLES" }
  ],
  "COMPUTADORES PC": [
    { de: /\bMEM DDR\d/, para: "MEMORIA" },
    { de: /^FORMATACAO (PC|NOTE) \( ?SEM BACKUP\)$/, para: "FORMATACAO PC ( SEM BACKUP)" },
    { de: /^LIMPEZA INTERNA (PC|NOTE)$/, para: "LIMPEZA INTERNA PC/ NOTE" },
    { de: /^LIMPEZA MAQUINA GAMER/, para: "LIMPEZA MAQUINA/ NOTE GAMER" },
    { de: /^MONTAGEM PC GAMER SIMPLES$/, para: "MONTAGEM PC GAMER SIMPLES" },
    { de: /^MONTAGEM PC GAMER TOP$/, para: "MONTAGEM PC GAMER TOP" },
    { de: /^PROTOCOLO VIRABC$/, para: "PROTOCOLO VIRABC" },
    { de: /^FONTE\b/, para: "FONTE PC" },
    { de: /^(SSD|NVME|NMVE)\b/, para: "SSD, NVME" },
    { de: /^PLACA DE VIDEO\b/, para: "PLACA DE VIDEO" },
    { de: /^PLACA MAE\b/, para: "PLACA MAE" },
    { de: /^CONECTOR DE ENERGIA\b/, para: "CONECTOR DE ENERGIA NOTE" },
    { de: /^TECLADO NOTE\b/, para: "TECLADO NOTE" },
    { de: /^TELA (NOTE|SEMI NOVA)\b/, para: "TELA NOTE" },
    { de: /^REPARO DE PLACA NOTE COMUM\b/, para: "REPARO DE PLACA NOTE COMUM (A PARTIR DE)" },
    { de: /^REPARO DE CARCACA\b/, para: "REPARO DE CARCACA (A PARTIR DE)" },
    { de: /^SUBSTITUICAO DE CARCACA\b/, para: "SUBSTITUICAO DE CARCACA (A PARTIR DE)" }
  ],
  "MACBOOK / IMAC": [
    { de: /^DESOXIDACAO MACBOOK\/IMAC$/, para: "DESOXIDACAO MACBOOK/IMAC" },
    { de: /^PROTOCOLO MACBOOK\/IMAC$/, para: "PROTOCOLO MACBOOK/IMAC" },
    { de: /^FORMATACAO MACBOOK\/IMAC$/, para: "FORMATACAO MACBOOK/IMAC" },
    { de: /^LIMPEZA MACBOOK\b/, para: "LIMPEZA MACBOOK" },
    { de: /^LIMPEZA IMAC\b/, para: "LIMPEZA IMAC" },
    { de: /^REPARO DE PLACA\b/, para: "REPARO DE PLACA" },
    { de: /^CONECTOR DE ENERGIA\b/, para: "CONECTOR DE ENERGIA" },
    { de: /^TECLADO MACBOOK\b/, para: "TECLADO MACBOOK" },
    { de: /^TELA MACBOOK\b/, para: "LCD MACBOOK" }
  ],
  VIDEOGAMES: [
    { de: /^LIMPEZA SIMPLES C\/ PASTA TERMICA\b/, para: "LIMPEZA (PS4, PS5, XBOX ONE, SERIES)" },
    { de: /^TROCA DE USB\/HDMI$/, para: "TROCA DE USB/HDMI" },
    { de: /^REPARO DE PLACA$/, para: "REPARO DE PLACA" },
    { de: /^TELA NINTENDO SWITCH\b/, para: "TELA NINTENDO SWITCH V1, V2 E LITE" },
    { de: /^(CONSERTO DUAL SENSE|CONTROLE XBOX)\b/, para: "CONSERTO CONTROLE" }
  ]
};

/** Índice grupo → serviço normalizado → texto do prazo, a partir da tabela de prazos. */
export const indexarPrazos = (prazos: ItemDePrazo[]): Map<string, string> => {
  const indice = new Map<string, string>();
  for (const z of prazos || []) {
    const prazo = textoDoPrazo(z);
    if (!prazo) continue;
    const chave = `${normalizar(z?.equipment)}|${normalizar(z?.service)}`;
    if (!indice.has(chave)) indice.set(chave, prazo);
  }
  return indice;
};

/** O prazo de um item da tabela de preços, ou `null` se nenhuma regra casa. */
export const prazoDoItem = (
  item: ItemDePreco,
  indice: Map<string, string>
): string | null => {
  const categoria = normalizar(item?.category);
  const grupo = GRUPO_POR_CATEGORIA[categoria];
  if (!grupo) return null;
  const servico = normalizar(item?.service);
  const modelo = normalizar(item?.model);
  for (const regra of REGRAS_DE_PRAZO[grupo] || []) {
    if (!regra.de.test(servico)) continue;
    const alvo =
      typeof regra.para === "function" ? regra.para({ categoria, modelo }) : regra.para;
    if (!alvo) return null;
    return indice.get(`${grupo}|${normalizar(alvo)}`) || null;
  }
  return null;
};

/* ---------------------------------------------------------------------------
 * O produto
 * ------------------------------------------------------------------------- */

/**
 * O item da tabela de preços no formato do núcleo de sincronização.
 *
 * - Nome = serviço + modelo ("CONECTOR DE CARGA iPhone XS"), que é como o
 *   cliente pergunta e o que a busca do agente quebra em palavras. Com modelo
 *   "Serviços gerais" (PC, notebook, videogame) fica só o serviço — a categoria
 *   já diz de que aparelho é, e a busca também procura nela.
 * - Código = `id` da VIRABC ("IPHONE:I12"): estável e único na tabela.
 * - Quantidade `null`: é serviço, não há saldo.
 */
export const paraProdutoExternoVirabc = (
  item: ItemDePreco,
  indice: Map<string, string>
): ProdutoExterno => {
  const servico = texto(item?.service);
  const modelo = texto(item?.model);
  const generico = !modelo || /^servi[cç]os gerais$/i.test(modelo);
  const nome = generico ? servico : `${servico} ${modelo}`;

  const centavos = item?.priceCents;
  const valor =
    centavos === null || centavos === undefined || centavos === ""
      ? null
      : Number(centavos);
  const preco = valor !== null && Number.isFinite(valor) && valor > 0 ? valor / 100 : null;
  const display = texto(item?.display);

  return {
    codigo: texto(item?.id),
    nome,
    quantidade: null,
    precoVenda: preco,
    precoCusto: null,
    categoria: texto(item?.category) || null,
    marca: null,
    unidade: null,
    codigoBarras: null,
    estoqueMinimo: null,
    ativo: true,
    tipo: "servico",
    prazo: prazoDoItem(item, indice),
    // Com preço, não há texto; sem preço, o que a loja escreveu ("CONSULTAR").
    textoDoPreco: preco !== null ? null : display || null
  };
};

/* ---------------------------------------------------------------------------
 * A API
 * ------------------------------------------------------------------------- */

export interface CredencialVirabc {
  baseUrl?: string | null;
  tokenPrecos: string;
  tokenPrazos?: string | null;
}

const chamar = async (base: string, caminho: string, token: string): Promise<any> => {
  const { data } = await axios.get(`${base.replace(/\/+$/, "")}${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    timeout: 60000
  });
  if (!data || !Array.isArray(data.items)) {
    throw new Error("a resposta não tem a lista `items`");
  }
  return data;
};

export const buscarPrecos = async (c: CredencialVirabc): Promise<ItemDePreco[]> =>
  (await chamar(c.baseUrl || BASE_VIRABC, CAMINHO_PRECOS, c.tokenPrecos)).items;

export const buscarPrazos = async (c: CredencialVirabc): Promise<ItemDePrazo[]> =>
  c.tokenPrazos
    ? (await chamar(c.baseUrl || BASE_VIRABC, CAMINHO_PRAZOS, c.tokenPrazos)).items
    : [];

/** Os códigos que a VIRABC documenta, em português. */
export const motivoDoErroVirabc = (err: any, tabela: string): string => {
  const status = err?.response?.status;
  if (status === 401) return `A VIRABC recusou o token da tabela de ${tabela} (401): token ausente ou inválido.`;
  if (status === 405) return `A VIRABC recusou o método da tabela de ${tabela} (405).`;
  if (status === 503) return `A tabela de ${tabela} da VIRABC está temporariamente indisponível (503). Tente mais tarde.`;
  if (status) return `A VIRABC respondeu com erro ${status} na tabela de ${tabela}.`;
  if (err?.code === "ENOTFOUND" || err?.code === "EAI_AGAIN") {
    return "Não consegui alcançar o portal da VIRABC (DNS).";
  }
  if (err?.code === "ECONNABORTED") return `A tabela de ${tabela} da VIRABC demorou demais para responder.`;
  return `Tabela de ${tabela} da VIRABC: ${err?.message || "falha desconhecida"}.`;
};
