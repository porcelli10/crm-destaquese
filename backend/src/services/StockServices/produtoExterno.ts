/*
 * O produto vindo de fora, num formato só.
 *
 * ## Por que existe um normalizador, e não um parser direto
 *
 * As duas origens (planilha do lojista e API do Minha Loja Conectada)
 * descrevem a mesma coisa com nomes diferentes, e nenhuma das duas é estável:
 * a planilha é digitada por gente ("Qtde", "QUANTIDADE", "Estoque") e a
 * documentação publicada da API **não traz um único exemplo de resposta** — a
 * collection do Postman tem a lista de endpoints e zero corpos salvos.
 *
 * Escrever o parser em cima de um palpite de nome de campo produziria a pior
 * falha possível: a sincronização roda, não dá erro em lugar nenhum e grava
 * saldo zero em tudo, porque o campo que ela procurava não existe. Por isso
 * cada campo aceita uma LISTA de nomes, `quantidade` volta como `null` quando
 * nenhum deles apareceu (≠ zero, e o sincronizador não toca no saldo nesse
 * caso), e `camposReconhecidos` conta o que casou — é o que a tela mostra no
 * botão "Testar", com o registro cru ao lado.
 *
 * Descoberto o nome real, a lista continua útil: é ela que faz a planilha do
 * lojista entrar sem ele ter de renomear coluna.
 */

/** O produto de fora, depois de traduzido. */
export interface ProdutoExterno {
  /** Chave da sincronização. Sem ela o item é pulado — ver o sincronizador. */
  codigo: string;
  nome: string;
  /** `null` = a origem não informou. NÃO é zero: zero é "acabou". */
  quantidade: number | null;
  precoVenda: number | null;
  precoCusto: number | null;
  categoria: string | null;
  marca: string | null;
  unidade: string | null;
  codigoBarras: string | null;
  /** Abaixo disto a tela avisa. Só é gravado ao CRIAR o produto. */
  estoqueMinimo: number | null;
  ativo: boolean | null;
  /**
   * Vira `Products.tracksStock`. Ausente (`undefined`) = a origem não opina e
   * a coluna não é tocada — é o caso de toda origem que não usa
   * `StockIntegrations.stockGroups`.
   */
  controlaEstoque?: boolean;
  /**
   * Os três abaixo só existem para origem que é TABELA DE PREÇOS de serviço
   * (VIRABC). Ausente (`undefined`) = a origem não opina e a coluna não é
   * tocada — é o caso de todas as outras.
   */
  /** `"servico"` = mão de obra: sempre disponível e sem saldo. */
  tipo?: "servico";
  /** Vira `Products.leadTime`. `null` = limpa. */
  prazo?: string | null;
  /** Vira `Products.priceText` ("CONSULTAR"). `null` = limpa. */
  textoDoPreco?: string | null;
}

type Alias = { campo: keyof ProdutoExterno; nomes: string[] };

/*
 * A ordem importa: o primeiro nome encontrado vence. `ref` vem primeiro
 * porque é o que a doc do Minha Loja Conectada usa nos dois endpoints de
 * produto (`?ref=5556711` e o filtro `ref` da listagem); `produto_id` fica
 * por último porque é o id interno deles, útil só se não houver mais nada.
 */
export const ALIASES: Alias[] = [
  {
    campo: "codigo",
    nomes: [
      "ref",
      "referencia",
      "codigo",
      "cod",
      "sku",
      "codigo_interno",
      "codigo_produto",
      "codprod",
      "produto_id"
    ]
  },
  {
    campo: "nome",
    // "modelo" por último: a Oficial TI (74) chama a peça assim.
    nomes: [
      "descricao",
      "nome",
      "produto",
      "name",
      "titulo",
      "description",
      "modelo"
    ]
  },
  {
    campo: "quantidade",
    /*
     * `qtde_disponivel` é o nome REAL no Minha Loja Conectada, confirmado em
     * 2026-08-18 contra a instalação da Tupã. Ele vem primeiro por isso.
     *
     * A ausência dele custou uma sincronização inteira: 5.059 itens entraram
     * como "sem quantidade" e o saldo não foi tocado em nenhum. O `null` fez
     * o que devia (não zerou nada), mas o estoque continuou sendo o fictício
     * do PDF. Não remova nomes desta lista — cada um é uma instalação que já
     * funcionou.
     */
    nomes: [
      "qtde_disponivel",
      "quantidade_disponivel",
      "qtde",
      "quantidade",
      "qtd",
      "qte",
      "estoque",
      "saldo",
      "qtde_estoque",
      "quantidade_estoque",
      "estoque_atual",
      "saldo_estoque",
      "stock",
      "disponivel"
    ]
  },
  {
    campo: "precoVenda",
    nomes: [
      "preco_venda",
      "valor_venda",
      "preco_de_venda",
      "preco",
      "valor",
      "price"
    ]
  },
  {
    campo: "precoCusto",
    /*
     * `preco_de_custo` é como o Nextar escreve a coluna ("Preço de custo"), e
     * a ausência dele fazia TODO produto vindo dali entrar com custo zero —
     * sem erro nenhum, porque custo ausente vira `null`, e `null` é legítimo.
     * O estrago apareceria só no relatório de margem, onde a loja veria lucro
     * de 100% em cima do catálogo inteiro.
     */
    nomes: [
      "preco_custo",
      "preco_de_custo",
      "valor_custo",
      "custo",
      "preco_compra",
      "valor_compra",
      "cost"
    ]
  },
  { campo: "categoria", nomes: ["categoria", "grupo", "category", "secao"] },
  { campo: "marca", nomes: ["marca", "fabricante", "brand"] },
  {
    campo: "unidade",
    // "medida" é o nome no Minha Loja Conectada (vem "UN").
    nomes: [
      "medida",
      "unidade",
      "unidade_medida",
      "unidade_de_medida",
      "und",
      "un",
      "sigla",
      "unit"
    ]
  },
  {
    campo: "codigoBarras",
    // "cod_barra", no singular, é o do Minha Loja Conectada.
    nomes: [
      "cod_barra",
      "cod_barras",
      "codigo_barras",
      "codigo_de_barras",
      "codbarras",
      "barras",
      "ean",
      "gtin",
      "barcode"
    ]
  },
  {
    campo: "estoqueMinimo",
    nomes: [
      "estoque_minimo",
      "qtde_minima",
      "quantidade_minima",
      "minimo",
      "min_stock",
      "minstock"
    ]
  },
  { campo: "ativo", nomes: ["ativo", "status", "situacao", "active"] }
];

const SEM_ACENTO: Record<string, string> = {
  "á": "a", "à": "a", "ã": "a", "â": "a", "ä": "a",
  "é": "e", "ê": "e", "è": "e", "ë": "e",
  "í": "i", "î": "i", "ì": "i", "ï": "i",
  "ó": "o", "õ": "o", "ô": "o", "ò": "o", "ö": "o",
  "ú": "u", "û": "u", "ù": "u", "ü": "u",
  "ç": "c", "ñ": "n"
};

/**
 * A mesma chave escrita de todo jeito vira uma só: "Qtde. Estoque",
 * "QTDE_ESTOQUE" e "qtdeEstoque" caem em `qtde_estoque`.
 *
 * O camelCase é quebrado ANTES de baixar a caixa — senão `precoVenda` viraria
 * `precovenda` e não casaria com a planilha que escreve "Preço Venda".
 */
export const chaveNormalizada = (chave: string): string =>
  String(chave || "")
    /*
     * O que está entre parênteses é unidade, não nome: "Preço (R$)" e
     * "Custo (R$)" viravam `preco_r` e `custo_r`, e a Oficial TI importou
     * 1.219 produtos com preço e custo zerados (2026-10-23).
     */
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[à-üñ]/g, c => SEM_ACENTO[c] || c)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/**
 * Número em pt-BR ou em inglês, sem inventar valor.
 *
 * `"1.234,56"` e `"1234.56"` são o mesmo número escrito por dois sistemas. O
 * que separa os dois é a vírgula: havendo vírgula, o ponto é separador de
 * milhar e some. Sem esse cuidado `"1.234,56"` viraria `1.234` — um preço mil
 * vezes menor, gravado sem erro nenhum.
 *
 * Vazio devolve `null`, nunca `0`: `Number("")` é 0, e "não informado"
 * viraria "acabou o estoque".
 */
export const paraNumero = (valor: any): number | null => {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;

  let texto = String(valor).trim();
  if (!texto) return null;

  const temReais = /R\$/i.test(texto);
  texto = texto.replace(/[^\d,.-]/g, "");
  if (!texto || texto === "-") return null;

  if (texto.includes(",")) {
    texto = texto.replace(/\./g, "").replace(",", ".");
  } else if (
    /^-?\d{1,3}(\.\d{3}){2,}$/.test(texto) ||
    (temReais && /^-?\d{1,3}(\.\d{3})+$/.test(texto))
  ) {
    /*
     * Ponto de milhar SEM centavos: "R$ 1.100" é mil e cem. Sem isto virava
     * R$ 1,10 — 20 telas da Km Multi (102) gravadas assim em 2026-12-01.
     * Só com "R$" (ou com dois grupos, "1.234.567"): "1.500" puro de uma API
     * em inglês continua 1,5.
     */
    texto = texto.replace(/\./g, "");
  }

  const n = Number(texto);
  return Number.isFinite(n) ? n : null;
};

/*
 * Categoria e marca costumam vir como objeto (`{id, nome}`) na API e como
 * texto na planilha. Um `String(objeto)` gravaria "[object Object]" no
 * cadastro — visível, feio e sem conserto automático depois.
 */
const paraTexto = (valor: any): string | null => {
  if (valor === null || valor === undefined) return null;

  if (typeof valor === "object") {
    const dentro =
      valor.nome ?? valor.descricao ?? valor.name ?? valor.titulo ?? null;
    return dentro === null || dentro === undefined
      ? null
      : String(dentro).trim() || null;
  }

  const texto = String(valor).trim();
  return texto || null;
};

/*
 * "Ativo" chega como booleano, como 1/0, como "S"/"N" e como "Inativo". Nada
 * reconhecido devolve `null`, e o sincronizador lê `null` como "a origem não
 * disse" — não como "está inativo". Desativar produto por causa de um campo
 * que ninguém mandou tiraria a peça do orçamento sem motivo.
 */
const paraBooleano = (valor: any): boolean | null => {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor === "boolean") return valor;

  const texto = chaveNormalizada(String(valor));
  if (["1", "true", "s", "sim", "y", "yes", "ativo", "a"].includes(texto)) {
    return true;
  }
  if (["0", "false", "n", "nao", "no", "inativo", "i"].includes(texto)) {
    return false;
  }
  return null;
};

/** As chaves do registro cru, já normalizadas, apontando para o valor. */
const indexar = (bruto: any): Record<string, any> => {
  const mapa: Record<string, any> = {};
  Object.keys(bruto || {}).forEach(chave => {
    const normal = chaveNormalizada(chave);
    /*
     * A primeira ocorrência vence: uma planilha com "Preço" e "Preço " (com
     * espaço no fim) não deve trocar o valor pelo da segunda coluna, que em
     * planilha exportada é quase sempre a vazia.
     */
    if (!(normal in mapa)) mapa[normal] = bruto[chave];
  });
  return mapa;
};

const achar = (mapa: Record<string, any>, nomes: string[]): any => {
  for (const nome of nomes) {
    if (nome in mapa && mapa[nome] !== "" && mapa[nome] !== null) {
      return mapa[nome];
    }
  }
  return undefined;
};

/*
 * Preço de venda com complemento no nome da coluna: "Valor Pix", "Preço à
 * vista", "Valor final". Só entra quando nenhum nome exato casou. A Km Multi
 * (102) importou "VALOR PIX" em 2026-12-02: a coluna foi ignorada calada
 * ("0 atualizados") e 119 produtos recriados ficaram com preço zero. Lista
 * fechada de complementos: "valor_frete" ou "valor_desconto" não são preço.
 */
const PRECO_COM_COMPLEMENTO =
  /^(preco|valor)_(de_)?(venda_)?(pix|a_vista|avista|vista|final|unitario|unit|varejo|loja|dinheiro|cartao|cliente)$/;

const colunaDePrecoComComplemento = (
  mapa: Record<string, any>
): string | undefined =>
  Object.keys(mapa).find(
    chave =>
      PRECO_COM_COMPLEMENTO.test(chave) &&
      mapa[chave] !== "" &&
      mapa[chave] !== null
  );

/*
 * Colunas que DISTINGUEM a mesma peça em linhas diferentes da planilha. Na
 * Oficial TI (74) o "Apple iPhone – X" vem três vezes — JK, sem qualidade e
 * OLED, com preços diferentes —, e sem isto os três entravam com o mesmo nome:
 * ninguém na lista nem o agente na busca saberia qual é qual.
 *
 * Só a planilha usa: as integrações (MLC, Nex, SmartPOS) passam pelo mesmo
 * tradutor e não podem ter o nome mudado por um campo que nunca pediram.
 */
const VARIACOES = ["qualidade", "aro"];

/** "Não informado", "-", "N/A": a célula existe mas não diz nada. */
const ehValorVazio = (texto: string): boolean => {
  const chave = chaveNormalizada(texto);
  return !chave || chave.startsWith("nao_inform") || ["na", "n_a", "nenhum", "nenhuma"].includes(chave);
};

export const nomeComVariacoes = (bruto: any, nome: string): string => {
  if (!nome) return nome;
  const mapa = indexar(bruto);
  const extras = VARIACOES.map(v => paraTexto(mapa[v]))
    .filter((t): t is string => !!t && !ehValorVazio(t));
  return extras.length ? `${nome} - ${extras.join(" - ")}` : nome;
};

/**
 * Traduz um registro cru (linha de planilha ou item da API) para o formato
 * único. Campo não encontrado vira `null` — nunca um valor inventado.
 */
export const normalizarProdutoExterno = (bruto: any): ProdutoExterno => {
  const mapa = indexar(bruto);
  const achado = (campo: keyof ProdutoExterno) => {
    const alias = ALIASES.find(a => a.campo === campo);
    const valor = alias ? achar(mapa, alias.nomes) : undefined;
    if (valor === undefined && campo === "precoVenda") {
      const coluna = colunaDePrecoComComplemento(mapa);
      return coluna ? mapa[coluna] : undefined;
    }
    return valor;
  };

  return {
    codigo: (paraTexto(achado("codigo")) || "").trim(),
    nome: paraTexto(achado("nome")) || "",
    quantidade: paraNumero(achado("quantidade")),
    precoVenda: paraNumero(achado("precoVenda")),
    precoCusto: paraNumero(achado("precoCusto")),
    categoria: paraTexto(achado("categoria")),
    marca: paraTexto(achado("marca")),
    unidade: paraTexto(achado("unidade")),
    codigoBarras: paraTexto(achado("codigoBarras")),
    estoqueMinimo: paraNumero(achado("estoqueMinimo")),
    ativo: paraBooleano(achado("ativo"))
  };
};

/** O saldo da mesma peça em OUTRA unidade da loja. */
export interface SaldoDeOutraUnidade {
  unidade: string;
  quantidade: number;
}

export interface SaldoPorUnidade {
  /** Saldo na unidade a que o token pertence. É o que vira `Products.stock`. */
  local: number | null;
  /** Somado nas outras unidades. `null` = a origem não informou. */
  outras: number | null;
  detalhe: SaldoDeOutraUnidade[];
}

/**
 * Lê o saldo por unidade do **endpoint de DETALHE** (`/api/v1/produto/?ref=`).
 *
 * A listagem não traz nada disto — só `qtde_disponivel`, que é o saldo local.
 * Quem tem as duas quantidades é o detalhe, um produto por chamada:
 *
 * ```json
 * { "disponivel": 3,
 *   "disponivel_outras_unidades": 8,
 *   "disponibilidade": [{ "unidade": "Tigre Cell", "qtde": 8 }] }
 * ```
 *
 * Repare que no detalhe o saldo local se chama **`disponivel`**, e não
 * `qtde_disponivel` como na listagem. São dois nomes para a mesma coisa na
 * mesma API — motivo suficiente para o conhecimento sobre nomes de campo morar
 * todo neste arquivo, e não espalhado em quem chama.
 *
 * **`disponivel_outras_unidades` é exato, não derivado do `detalhe`.** Somar a
 * lista daria o mesmo número hoje, mas se a API um dia omitir uma unidade da
 * lista (permissão, filial inativa) a soma mentiria para baixo em silêncio.
 * Quando o campo não vem, aí sim a soma da lista é o melhor palpite disponível.
 */
export const saldoPorUnidade = (bruto: any): SaldoPorUnidade => {
  const mapa: Record<string, any> = {};
  Object.keys(bruto || {}).forEach(chave => {
    const normal = chaveNormalizada(chave);
    if (!(normal in mapa)) mapa[normal] = bruto[chave];
  });

  const lista = Array.isArray(mapa.disponibilidade) ? mapa.disponibilidade : [];

  const detalhe: SaldoDeOutraUnidade[] = lista
    .map((linha: any) => ({
      unidade:
        paraTexto(linha?.unidade ?? linha?.nome ?? linha?.filial) || "outra unidade",
      quantidade: paraNumero(linha?.qtde ?? linha?.quantidade) ?? 0
    }))
    .filter((linha: SaldoDeOutraUnidade) => linha.quantidade !== 0);

  const informado = paraNumero(
    mapa.disponivel_outras_unidades ?? mapa.qtde_outras_unidades
  );

  return {
    local: normalizarProdutoExterno(bruto).quantidade,
    outras:
      informado !== null
        ? informado
        : detalhe.length
        ? detalhe.reduce((soma, l) => soma + l.quantidade, 0)
        : null,
    detalhe
  };
};

/**
 * Qual nome de campo casou com cada coisa, para a tela do "Testar" mostrar.
 *
 * É o que transforma "não veio saldo" numa resposta acionável: ou o campo tem
 * outro nome (e ele está no registro cru exibido ao lado), ou a origem não
 * manda quantidade nenhuma — e as duas conclusões pedem ações diferentes.
 */
export const camposReconhecidos = (
  bruto: any
): Record<string, string | null> => {
  const mapa = indexar(bruto);
  const resultado: Record<string, string | null> = {};

  ALIASES.forEach(({ campo, nomes }) => {
    const encontrado = nomes.find(
      nome => nome in mapa && mapa[nome] !== "" && mapa[nome] !== null
    );
    resultado[campo] =
      encontrado ||
      (campo === "precoVenda" ? colunaDePrecoComComplemento(mapa) : null) ||
      null;
  });

  return resultado;
};
