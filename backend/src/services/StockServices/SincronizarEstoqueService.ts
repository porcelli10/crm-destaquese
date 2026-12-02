import { Op } from "sequelize";

import Product from "../../models/Product";
import { logger } from "../../utils/logger";
import { extrairModelos } from "./extrairModelos";
import MoveStockService from "./MoveStockService";
import { createProduct } from "./ProductServices";
import { ProdutoExterno } from "./produtoExterno";
import RemoverProdutosService from "./RemoverProdutosService";

/*
 * Núcleo da alimentação do estoque por uma origem externa.
 *
 * ## UMA implementação para os dois caminhos
 *
 * Planilha e API do Minha Loja Conectada entram os dois AQUI, já traduzidos
 * para `ProdutoExterno`. Duas implementações divergiriam justamente no que é
 * silencioso — uma criaria produto que a outra pula, uma escreveria preço que
 * a outra preserva — e a divergência apareceria como "importei pelo CSV e deu
 * outro resultado". É a mesma regra do `buildWhere` dos Relatórios e do
 * `buildServiceOrderWhere` das O.S.
 *
 * ## O saldo entra como AJUSTE, nunca como UPDATE
 *
 * `Products.stock` só muda por `MoveStockService` (ver o CLAUDE.md), e o tipo
 * certo aqui é "ajuste": a quantidade que vem de fora é o saldo QUE PASSA A
 * VALER, exatamente como uma contagem física. O razão guarda a diferença, e
 * ajuste que não muda nada não vira linha — por isso sincronizar de hora em
 * hora não polui o extrato.
 *
 * Entrada ou saída estariam errados: eles SOMAM ao que já existe, e cada
 * rodada dobraria o saldo.
 */

export type OrigemDoEstoque =
  | "planilha"
  | "minhalojaconectada"
  | "nex"
  | "smartpos"
  | "gestaoclick"
  | "virabc";

/*
 * O rótulo vira o `reason` do movimento no razão do produto. Ele é o que o
 * lojista lê meses depois para entender por que o saldo mudou — por isso cada
 * origem tem o seu, e não um "Sincronização" genérico que não diria QUAL
 * sistema afirmou aquele número.
 */
const ROTULO: Record<OrigemDoEstoque, string> = {
  planilha: "Importado de planilha",
  minhalojaconectada: "Sincronizado com o Minha Loja Conectada",
  nex: "Sincronizado com o Nex",
  smartpos: "Sincronizado com a SmartPOS",
  gestaoclick: "Sincronizado com o GestãoClick",
  virabc: "Sincronizado com a tabela de preços da VIRABC"
};

export interface ResumoDaSincronizacao {
  total: number;
  criados: number;
  atualizados: number;
  saldoAjustado: number;
  /** Sem código: pulado, porque não há como reencontrá-lo na próxima rodada. */
  semCodigo: number;
  /** Código novo, sem nome: não dá para cadastrar um produto sem nome. */
  semNome: number;
  /** A origem não informou quantidade — o saldo daqui não foi tocado. */
  semQuantidade: number;
  /**
   * Nome diferente da origem num produto que já existe, com "atualizar nomes"
   * desligado: o nome daqui ficou. Sem o número, "0 atualizados" parece que a
   * planilha não tinha nada de novo (Km Multi, 2026-12-02: 247 nomes trocados).
   */
  nomesDiferentes: number;
  /** Existe aqui e não veio na origem — ou seja, saiu do catálogo de lá. */
  naoVieram: number;
  /** Quantos desses foram REMOVIDOS do catálogo daqui. */
  removidos: number;
  /**
   * Por que a remoção não aconteceu, quando não aconteceu. `null` quando ela
   * aconteceu ou quando não havia o que remover.
   */
  remocaoBloqueada: string | null;
  /**
   * QUAIS não vieram, com código e nome.
   *
   * O número sozinho não é acionável: "7 produtos" não diz se são peças
   * descontinuadas ou meio catálogo sumindo por um filtro errado. Cortado em
   * `MAX_NA_LISTA` — o contador continua exato.
   */
  ausentes: { sku: string; name: string }[];
  /** Não removidos por estarem em uma compra — ver `RemoverProdutosService`. */
  emCompra: { sku: string; name: string }[];
  falhas: { codigo: string; erro: string }[];
  simulado: boolean;
}

/**
 * Acima disto a rodada NÃO remove nada.
 *
 * A decisão do Fabio em 2026-09-01 é que produto fora da carga sai do catálogo:
 * se não veio da origem, não existe. Isso resolve o caso real — 7 peças
 * descontinuadas na empresa 33 — mas não elimina o modo de falha que a contagem
 * protegia: **uma carga filtrada ou parcial devolve "faltou tudo"**, e aí a
 * mesma regra apagaria o catálogo inteiro da loja, com o agente de IA passando
 * a responder "não temos" para a prateleira toda.
 *
 * A proporção é o que separa os dois casos, e os números da produção mostram o
 * quanto ela é folgada: na empresa 33 faltam 7 de 2.379 (**0,3%**), e nas
 * outras três integrações ativas faltam **zero** — inclusive na 18, que tem
 * 5.101 produtos. Uma página perdida da paginação do Nex (500 itens) seria
 * 21%, e cai fora na hora.
 *
 * Estourado o limite, nada é apagado e a tela mostra a lista: quem conhece o
 * negócio decide, e o botão de excluir em massa já existe na tela de Estoque.
 */
const LIMITE_DE_REMOCAO = 0.2;

/** Quantos ausentes cabem no relatório. O contador não é cortado. */
const MAX_NA_LISTA = 50;

/**
 * As origens em que a carga é o CATÁLOGO INTEIRO — e só nelas "não veio"
 * significa "não existe mais".
 *
 * O Nex e o Minha Loja Conectada são consultados por API e devolvem o catálogo
 * todo, página a página. A **planilha não**: ela é o arquivo que alguém montou,
 * e o uso normal é mandar um pedaço — vinte linhas para corrigir preço. Ali
 * "não veio" quer dizer "não estava na planilha", que é outra coisa.
 *
 * A trava de proporção barraria a maioria desses casos por acidente, mas
 * depender dela seria contar com a sorte: uma planilha com 90% do catálogo
 * passaria e apagaria os outros 10%.
 */
const ORIGENS_SNAPSHOT: OrigemDoEstoque[] = [
  "nex",
  "minhalojaconectada",
  "smartpos",
  "gestaoclick"
];

interface Request {
  companyId: number;
  itens: ProdutoExterno[];
  origem: OrigemDoEstoque;
  userId?: number | null;
  /** Sobrescreve preço de venda e custo com o que veio de fora. */
  atualizarPrecos?: boolean;
  /**
   * Sobrescreve o NOME (e re-extrai `compatibleModels` dele). Desligado por
   * padrão — ver o comentário "O NOME nunca é sobrescrito" abaixo; a exceção
   * é a loja onde a origem é a única verdade (flag `updateNames` da
   * integração, caso Tigre 27/08).
   */
  atualizarNomes?: boolean;
  /** Cria o que existe lá e não existe aqui. */
  criarNovos?: boolean;
  /** Conta tudo e não grava nada. */
  simular?: boolean;
}

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/** Duas casas, para não comparar 10 com 10.00 e achar que mudou. */
const iguais = (a: any, b: any): boolean =>
  Math.round(numero(a) * 100) === Math.round(numero(b) * 100);

const SincronizarEstoqueService = async ({
  companyId,
  itens,
  origem,
  userId = null,
  atualizarPrecos = true,
  atualizarNomes = false,
  criarNovos = true,
  simular = false
}: Request): Promise<ResumoDaSincronizacao> => {
  const resumo: ResumoDaSincronizacao = {
    total: itens.length,
    criados: 0,
    atualizados: 0,
    saldoAjustado: 0,
    semCodigo: 0,
    semNome: 0,
    semQuantidade: 0,
    nomesDiferentes: 0,
    naoVieram: 0,
    removidos: 0,
    remocaoBloqueada: null,
    ausentes: [],
    emCompra: [],
    falhas: [],
    simulado: simular
  };

  /*
   * O catálogo inteiro da empresa vem numa consulta só, indexado por código.
   *
   * São 4.670 produtos na maior base hoje: um `findOne` por item seriam 4.670
   * idas ao banco, e a importação passaria de segundos para minutos com a
   * requisição HTTP esperando por ela.
   */
  const existentes = await Product.findAll({
    where: { companyId, sku: { [Op.ne]: null } as any },
    /*
     * `category` está aqui porque a chave de nome compara com ela. Sem a
     * coluna na lista, `alvo.category` vem undefined, TODA categoria da
     * origem "difere" e a rodada reescreve o catálogo inteiro — a simulação
     * na Alfa acusou 2.443 atualizados para 476 nomes de fato diferentes.
     */
    attributes: [
      "id",
      "sku",
      "name",
      "category",
      "stock",
      "salePrice",
      "costPrice",
      "type",
      "tracksStock",
      "leadTime",
      "priceText"
    ]
  });

  const porCodigo = new Map<string, Product>();
  existentes.forEach(p => {
    if (p.sku) porCodigo.set(p.sku.trim(), p);
  });

  const vistos = new Set<string>();

  for (const item of itens) {
    const codigo = (item.codigo || "").trim();

    /*
     * Sem código não há sincronização possível: o produto entraria de novo a
     * cada rodada, e em duas semanas o catálogo teria a mesma peça repetida
     * dezenas de vezes. Casar por NOME seria pior — "TELA A11" e "TELA A11
     * ORIGINAL" são produtos diferentes, e o encontro errado gravaria o saldo
     * de um no outro.
     */
    if (!codigo) {
      resumo.semCodigo += 1;
      continue;
    }

    vistos.add(codigo);
    const produto = porCodigo.get(codigo);

    try {
      let alvo = produto;

      if (!alvo) {
        if (!criarNovos) continue;

        if (!item.nome) {
          resumo.semNome += 1;
          continue;
        }

        if (!simular) {
          alvo = await createProduct(
            {
              name: item.nome,
              sku: codigo,
              barcode: item.codigoBarras || null,
              category: item.categoria || null,
              unit: item.unidade || "UN",
              salePrice: item.precoVenda ?? 0,
              costPrice: item.precoCusto ?? 0,
              /*
               * O mínimo entra só na CRIAÇÃO, como a categoria e a unidade.
               * Ele decide o alerta de "Repor" na tela, e sobrescrevê-lo a
               * cada rodada apagaria o número que o lojista ajustou aqui —
               * mesma razão de o nome nunca ser sobrescrito.
               */
              minStock: item.estoqueMinimo ?? 0,
              // Tabela de preços de serviço (VIRABC): nasce serviço.
              ...(item.tipo ? { type: item.tipo } : {})
            },
            companyId
          );
        }
        resumo.criados += 1;
      } else {
        /*
         * O NOME nunca é sobrescrito, de propósito. Quem renomeou uma peça
         * aqui fez isso para achá-la — e a descrição do fornecedor costuma
         * ser a abreviada ("FLEX P OWER E40"). Perder a correção a cada
         * sincronização seria o tipo de estrago que ninguém liga à
         * integração.
         *
         * A EXCEÇÃO é `atualizarNomes` (flag `updateNames` da integração):
         * na loja onde ninguém cura nome no CRM, o nome velho é o estrago —
         * a origem renomeia a peça ("...C75X...") e a busca do agente
         * continua cega para o nome novo (caso Tigre 27/08, com direito a
         * produto chamado "nada"). Nome novo re-extrai `compatibleModels`,
         * senão a lista estruturada seguiria descrevendo o nome antigo.
         */
        const mudou: any = {};
        if (atualizarPrecos) {
          if (item.precoVenda !== null && !iguais(alvo.salePrice, item.precoVenda)) {
            mudou.salePrice = item.precoVenda;
          }
          if (item.precoCusto !== null && !iguais(alvo.costPrice, item.precoCusto)) {
            mudou.costPrice = item.precoCusto;
          }
        }
        if (!atualizarNomes && item.nome && item.nome !== alvo.name) {
          resumo.nomesDiferentes += 1;
        }
        if (atualizarNomes && item.nome && item.nome !== alvo.name) {
          mudou.name = item.nome;
          const extracao = extrairModelos(item.nome);
          mudou.compatibleModels =
            extracao.confianca === "alta" ? extracao.modelos : null;
        }
        /*
         * A CATEGORIA acompanha o nome, pela mesma flag (2026-09-15). A Alfa
         * renomeou no Nex os 274 conectores de "C-C FLEX" para "DOCK CARGA" e
         * a categoria de "CONECTOR DE CARGA" para "DOCK CARGA"; o CRM seguiu
         * com os dois nomes velhos, e a busca por "dock" achava zero — com a
         * peça na prateleira e o nome certo no sistema de origem. Categoria
         * é campo de busca; se a origem manda no nome, manda nela também.
         * Categoria VAZIA na origem não apaga a daqui: seria trocar
         * informação por nada.
         */
        if (
          atualizarNomes &&
          item.categoria &&
          item.categoria !== (alvo.category || null)
        ) {
          mudou.category = item.categoria;
        }

        /*
         * Se o saldo deste produto vale (`stockGroups`, 2026-11-09). Ausente =
         * a origem não opina e a coluna fica como está.
         */
        if (
          item.controlaEstoque !== undefined &&
          (alvo.tracksStock ?? null) !== item.controlaEstoque
        ) {
          mudou.tracksStock = item.controlaEstoque;
        }

        /*
         * Tipo, prazo e texto do preço: só a origem que é tabela de preços de
         * serviço (VIRABC) opina, e aí ela manda — o prazo e o "CONSULTAR"
         * mudam lá, e um valor velho aqui seria o agente dizendo o prazo
         * errado. Ausente (`undefined`) não toca.
         */
        if (item.tipo !== undefined && alvo.type !== item.tipo) {
          mudou.type = item.tipo;
        }
        if (item.prazo !== undefined && (alvo.leadTime ?? null) !== item.prazo) {
          mudou.leadTime = item.prazo;
        }
        if (
          item.textoDoPreco !== undefined &&
          (alvo.priceText ?? null) !== item.textoDoPreco
        ) {
          mudou.priceText = item.textoDoPreco;
        }

        if (Object.keys(mudou).length) {
          if (!simular) await alvo.update(mudou);
          resumo.atualizados += 1;
        }
      }

      // Produto recém-criado: `createProduct` não conhece estas colunas.
      if (!produto && alvo && !simular) {
        const extras: any = {};
        if (item.controlaEstoque !== undefined) extras.tracksStock = item.controlaEstoque;
        if (item.prazo !== undefined) extras.leadTime = item.prazo;
        if (item.textoDoPreco !== undefined) extras.priceText = item.textoDoPreco;
        if (Object.keys(extras).length) await alvo.update(extras);
      }

      if (item.quantidade === null) {
        resumo.semQuantidade += 1;
        continue;
      }

      // Serviço não tem prateleira; o `MoveStockService` recusaria, e contar
      // como falha encheria o relatório de erro que não é erro.
      if (alvo && alvo.type === "servico") continue;

      if (simular) {
        if (!alvo || !iguais(alvo.stock, item.quantidade)) {
          resumo.saldoAjustado += 1;
        }
        continue;
      }

      if (!alvo) continue;

      const movimento = await MoveStockService({
        companyId,
        productId: alvo.id,
        type: "ajuste",
        quantity: item.quantidade,
        reason: ROTULO[origem],
        userId,
        /*
         * A origem manda saldo NEGATIVO, e ele é dado, não erro: 155 dos
         * 5.059 itens da Tupã estavam assim em 2026-08-19 (peça vendida sem
         * entrada registrada no sistema da loja).
         *
         * Sem isto, cada um vira `ERR_STOCK_QUANTITY_MUST_BE_POSITIVE` no
         * relatório e o produto fica com saldo **zero** — um número que a
         * loja não tem e que não bate com o sistema dela. Aqui o CRM é
         * espelho de leitura: se lá está -2, aqui é -2, em vermelho, que é
         * justamente o sinal de "faltou dar entrada em alguma coisa".
         */
        permitirNegativo: true
      });

      /*
       * `movement` só existe quando o saldo mudou de verdade — ajuste sem
       * diferença devolve `ok` sem criar linha. É por isso que o número que
       * a tela mostra é o de saldos REALMENTE ajustados, e não o de itens
       * processados: a segunda rodada de uma sincronização correta mostra
       * zero, que é a resposta certa.
       */
      if (movimento.ok && movimento.movement) resumo.saldoAjustado += 1;

      if (!movimento.ok && movimento.motivo !== "servico_nao_tem_saldo") {
        resumo.falhas.push({ codigo, erro: movimento.motivo || "falhou" });
      }
    } catch (err: any) {
      resumo.falhas.push({ codigo, erro: err?.message || String(err) });
    }
  }

  /*
   * O que existe aqui e não veio na origem SAI do catálogo.
   *
   * Decisão do Fabio em 2026-09-01: a origem é a verdade, e produto que não
   * vem dela não existe mais. Até aqui isto era só contado — a tela dizia "7
   * produto(s) não vieram" e ninguém tinha o que fazer com o número, porque
   * ele nem dizia QUAIS.
   *
   * A remoção passa pelo `RemoverProdutosService`, a implementação única de
   * apagar produto. Um `destroy` próprio aqui divergiria dele justamente no
   * que é silencioso: ele barra produto que está numa COMPRA, porque
   * `PurchaseItems.productId` é CASCADE e a linha da nota sumiria junto,
   * deixando o total da compra sem bater com a soma dos itens.
   *
   * `StockMovements.productId` também é CASCADE: o razão do produto vai com
   * ele, e não há desfazer. É o preço da decisão, e está dito na tela.
   */
  const ausentes = existentes.filter(p => p.sku && !vistos.has(p.sku.trim()));
  resumo.naoVieram = ausentes.length;
  resumo.ausentes = ausentes.slice(0, MAX_NA_LISTA).map(p => ({
    sku: (p.sku || "").trim(),
    name: p.name
  }));

  if (ausentes.length) {
    const proporcao = existentes.length ? ausentes.length / existentes.length : 1;

    if (!ORIGENS_SNAPSHOT.includes(origem)) {
      resumo.remocaoBloqueada =
        "a planilha é um envio parcial, não o catálogo inteiro — nada é removido por ela";
    } else if (simular) {
      resumo.remocaoBloqueada = "simulação: nada foi removido";
    } else if (!itens.length) {
      /*
       * Carga vazia é o caso mais puro de "filtro errado": nada veio, então
       * TUDO está ausente. Remover aqui apagaria o catálogo inteiro por causa
       * de uma sessão expirada ou de uma consulta que voltou vazia.
       */
      resumo.remocaoBloqueada =
        "a carga veio vazia — nada foi removido; confira a conexão com a origem";
    } else if (proporcao > LIMITE_DE_REMOCAO) {
      resumo.remocaoBloqueada =
        `${ausentes.length} de ${existentes.length} produtos (${Math.round(
          proporcao * 100
        )}%) ficaram de fora da carga — acima de ${Math.round(
          LIMITE_DE_REMOCAO * 100
        )}% nada é removido automaticamente. Confira o filtro da origem; se estiver certo, exclua pela tela de Estoque.`;
    } else {
      const remocao = await RemoverProdutosService({
        ids: ausentes.map(p => p.id),
        companyId
      });

      resumo.removidos = remocao.apagados;

      // O bloqueio vem com id e nome; o código é o que o lojista reconhece.
      const porId = new Map(ausentes.map(p => [p.id, p]));
      resumo.emCompra = remocao.bloqueados.map(b => ({
        sku: (porId.get(b.id)?.sku || "").trim(),
        name: b.name
      }));
    }
  }

  logger.info(
    `[estoque:${origem}] empresa ${companyId}: ${resumo.total} itens, ` +
      `${resumo.criados} criados, ${resumo.atualizados} atualizados, ` +
      `${resumo.saldoAjustado} saldos ajustados, ${resumo.falhas.length} falhas, ` +
      `${resumo.naoVieram} fora da carga, ${resumo.removidos} removidos, ` +
      `${resumo.semCodigo} sem código, ${resumo.semNome} sem nome` +
      (simular ? " [SIMULAÇÃO]" : "")
  );

  /*
   * A remoção vai para o log em WARN e com os CÓDIGOS. Ela também roda no job
   * das 02:00, sem ninguém olhando: se um dia sumir produto que não deveria, o
   * log é o único lugar onde dá para saber o que saiu e quando — a linha do
   * `Products` já não existe mais.
   */
  if (resumo.removidos) {
    logger.warn(
      `[estoque:${origem}] empresa ${companyId}: ${resumo.removidos} produto(s) ` +
        `REMOVIDOS por não virem na carga — ${resumo.ausentes
          .map(a => a.sku)
          .join(", ")}${resumo.naoVieram > MAX_NA_LISTA ? ", ..." : ""}`
    );
  }

  if (resumo.remocaoBloqueada && !simular) {
    logger.warn(
      `[estoque:${origem}] empresa ${companyId}: remoção NÃO executada — ${resumo.remocaoBloqueada}`
    );
  }

  return resumo;
};

export default SincronizarEstoqueService;
