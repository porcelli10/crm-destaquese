/**
 * O custo estimado de um disparo em massa na Meta, por mensagem.
 *
 * Disparo em massa não tem desfazer, e a Meta cobra POR MENSAGEM entregue, por
 * país e por CATEGORIA do template (marketing, utilidade, autenticação têm
 * tarifas diferentes). A pessoa precisa ver o tamanho da conta ANTES de
 * apertar o botão — do mesmo jeito que já vê o tamanho do público.
 *
 * ## O preço vem de DOIS lugares, e a tarifa configurada é a PRIMÁRIA
 *
 * A Meta não expõe um "quanto esta campanha vai custar" antes do envio. O que
 * ela tem (`pricing_analytics`) é o que ela JÁ cobrou — histórico, só depois
 * de entregar. Então:
 *
 * - **tarifa configurada** (R$, que o admin preenche a partir do rate card da
 *   Meta em Configurações › Opções) é o número MOSTRADO. É conhecido, está na
 *   moeda certa, e aparece já na primeira campanha, sem depender de disparo
 *   anterior.
 * - **tarifa real** (derivada do `pricing_analytics`: total cobrado ÷ entregues)
 *   serve para CONFERIR a configurada — se divergir, a tela avisa que a Meta
 *   reajustou. Não vira o número principal porque a escala do `cost` que a Meta
 *   devolve não é contratual aqui; usá-la como conferência é seguro, usá-la
 *   como preço cru seria apostar numa unidade que a doc não garante.
 *
 * Tudo aqui é FUNÇÃO PURA: o serviço busca a conexão, o template e os números;
 * estas funções só decidem. Testável sem banco nem rede.
 */

export type CategoriaDeTemplate = "marketing" | "utility" | "authentication";

/** Acima disto, a tarifa cobrada e a configurada são "diferentes" (a Meta mudou). */
export const TOLERANCIA_DE_DIVERGENCIA = 0.05;

/**
 * A `category` que a Meta devolve no template vira a chave da tarifa.
 *
 * Case-insensitive porque a Meta manda MAIÚSCULO (`MARKETING`) e um valor
 * desconhecido vira `null` — campanha sempre dispara MARKETING, UTILITY ou
 * AUTHENTICATION; "serviço" não é template, é resposta livre na janela de 24h.
 */
export const chaveDaCategoria = (
  category?: string | null
): CategoriaDeTemplate | null => {
  const c = String(category || "").trim().toLowerCase();
  if (c === "marketing") return "marketing";
  if (c === "utility") return "utility";
  if (c === "authentication") return "authentication";
  return null;
};

export const rotuloDaCategoria = (categoria: CategoriaDeTemplate): string => {
  if (categoria === "marketing") return "Marketing";
  if (categoria === "utility") return "Utilidade";
  return "Autenticação";
};

/**
 * A tarifa que a Meta COBROU por mensagem daquela categoria, do
 * `pricing_analytics`.
 *
 * A doc da Meta descreve a requisição mas NÃO fixa a forma de cada nó da
 * resposta — então o parser é deliberadamente tolerante: varre tudo, soma
 * `cost` e `volume` dos pontos cuja categoria bate, e divide. Qualquer campo
 * ausente, zero ou formato inesperado devolve `null` (a conferência
 * simplesmente não acontece; o preço configurado continua valendo). Nunca
 * lança, nunca inventa.
 */
export const tarifaDoPricingAnalytics = (
  resposta: any,
  categoria: CategoriaDeTemplate
): { tarifa: number | null; moeda: string | null } => {
  const alvo = categoria.toUpperCase();
  let custo = 0;
  let volume = 0;
  let moeda: string | null = null;

  const comer = (ponto: any) => {
    if (!ponto || typeof ponto !== "object") return;
    const cat = String(
      ponto.pricing_category ?? ponto.category ?? ""
    ).toUpperCase();
    if (cat !== alvo) return;
    const c = Number(ponto.cost ?? ponto.amount ?? ponto.total_cost);
    const v = Number(ponto.volume ?? ponto.count ?? ponto.message_count);
    if (Number.isFinite(c) && Number.isFinite(v) && v > 0) {
      custo += c;
      volume += v;
      if (!moeda && ponto.currency) moeda = String(ponto.currency);
    }
  };

  const andar = (no: any) => {
    if (!no) return;
    if (Array.isArray(no)) {
      no.forEach(andar);
      return;
    }
    if (typeof no !== "object") return;
    comer(no);
    // A resposta aninha os pontos em `data` e/ou `data_points`; descemos nos
    // dois sem assumir qual, e paramos de nos preocupar com o nome exato.
    if (Array.isArray(no.data_points)) no.data_points.forEach(andar);
    if (Array.isArray(no.data)) no.data.forEach(andar);
  };

  andar(resposta);

  if (volume <= 0) return { tarifa: null, moeda };
  return { tarifa: custo / volume, moeda };
};

export interface DadosDaEstimativa {
  /** Quantos contatos vão receber (o público do disparo). */
  contatos: number;
  categoria: CategoriaDeTemplate;
  /** R$ por mensagem que o admin configurou (ou null se não configurou). */
  tarifaConfigurada: number | null;
  /** R$ por mensagem que a Meta cobrou de verdade (ou null sem histórico). */
  tarifaReal: number | null;
}

export interface Estimativa {
  contatos: number;
  categoria: CategoriaDeTemplate;
  /** A tarifa usada no cálculo (a configurada, com a real como reserva). */
  tarifa: number | null;
  custo: number | null;
  /** De onde saiu a `tarifa`. */
  fonte: "configurada" | "meta" | "indisponivel";
  tarifaConfigurada: number | null;
  tarifaReal: number | null;
  /** A Meta cobrou diferente do configurado? (só quando os dois existem) */
  divergiu: boolean;
}

/**
 * Junta tudo: quanto a campanha deve custar, e se o número configurado ainda
 * confere com o que a Meta anda cobrando.
 */
export const montarEstimativa = ({
  contatos,
  categoria,
  tarifaConfigurada,
  tarifaReal
}: DadosDaEstimativa): Estimativa => {
  // A configurada é a PRIMÁRIA (ver o cabeçalho). A real só entra se não houver
  // configurada — melhor um número da Meta do que nenhum.
  const tarifa =
    tarifaConfigurada != null
      ? tarifaConfigurada
      : tarifaReal != null
      ? tarifaReal
      : null;

  const fonte: Estimativa["fonte"] =
    tarifaConfigurada != null
      ? "configurada"
      : tarifaReal != null
      ? "meta"
      : "indisponivel";

  const custo = tarifa != null ? contatos * tarifa : null;

  const divergiu =
    tarifaConfigurada != null &&
    tarifaReal != null &&
    tarifaConfigurada > 0 &&
    Math.abs(tarifaReal - tarifaConfigurada) / tarifaConfigurada >
      TOLERANCIA_DE_DIVERGENCIA;

  return {
    contatos,
    categoria,
    tarifa,
    custo,
    fonte,
    tarifaConfigurada,
    tarifaReal,
    divergiu
  };
};
