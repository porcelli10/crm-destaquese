import { Op, Sequelize } from "sequelize";

import AppError from "../../errors/AppError";
import {
  ACENTOS_DE,
  ACENTOS_PARA,
  colunaSemAcento
} from "../../helpers/buscaSemAcento";
import Product from "../../models/Product";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import ConsultarOutrasUnidadesService, {
  ResultadoDasOutrasUnidades
} from "./ConsultarOutrasUnidadesService";
import { pecaServeModelo, pecaServeTipo } from "./extrairModelos";
import { padroesDaVariante, termosDeBusca } from "./termosDeBusca";

interface Request {
  whatsappId: number | string;
  q?: string;
  /**
   * O modelo EXATO que o cliente pediu ("note 12", "iphone 12 mini"). Com ele,
   * cada item volta com `exactModel` dizendo se a peça serve AQUELE aparelho —
   * comparado contra `compatibleModels`, não contra o texto do nome. É o que
   * tira do LLM a decisão "12S serve num 12?" (não serve).
   */
  modelo?: string;
  /**
   * A PEÇA que o cliente pediu ("tela", "dock de carga", "bateria"). Com ela,
   * cada item volta com `exactPart` dizendo se é a mesma peça — o `modelo`
   * responde pelo APARELHO e não distingue tela de câmera frontal.
   */
  peca?: string;
  /**
   * Expõe o saldo exato. **Ligado por padrão** desde 2026-08-18 — passe
   * `false` para esconder. Ver o comentário no `map`.
   */
  quantidade?: boolean;
  limit?: number;
}

export interface ProdutoParaAgente {
  name: string;
  sku: string | null;
  unit: string;
  price: number;
  /**
   * `null` = a loja não controla quantidade (nenhum produto tem saldo): não dá
   * para afirmar "tem" nem "em falta". Só `false` é falta de verdade.
   */
  available: boolean | null;
  /** Saldo nesta unidade. Some com `quantidade=false`; serviço nunca tem. */
  quantity?: number;
  /**
   * Tem em OUTRA unidade da loja. Os dois campos vêm juntos, e só quando foi
   * possível saber: produto nunca consultado não ganha nenhum dos dois, porque
   * "não tem em outra unidade" é uma afirmação que exige ter perguntado.
   */
  availableOtherUnits?: boolean;
  quantityOtherUnits?: number;
  /**
   * O que a origem escreveu no lugar do preço ("CONSULTAR", "NÃO TEM") —
   * hoje só a tabela da VIRABC. Quando vem, `price` é 0 e não quer dizer
   * grátis: o agente repassa o texto.
   */
  priceText?: string;
  /** Prazo estimado do serviço ("1 hora", "15 dias"), quando a origem informa. */
  leadTime?: string;
  /**
   * `true`/`false` = a lista de modelos da peça responde; ausente = a peça
   * ainda não tem lista extraída (ou não veio `modelo`) — "não sei" não pode
   * virar `false`, senão peça certa sem backfill sumiria da cotação.
   */
  exactModel?: boolean;
  /**
   * `true`/`false` = é (ou não) a mesma PEÇA que o cliente pediu; ausente =
   * um dos dois lados não nomeia peça reconhecida (ou não veio `peca`). Mesma
   * regra do `exactModel`: "não sei" não vira `false`.
   */
  exactPart?: boolean;
}

const LIMITE_PADRAO = 10;
const LIMITE_MAXIMO = 25;

/**
 * Quantos produtos zerados podem virar consulta às outras unidades numa mesma
 * pergunta.
 *
 * O detalhe do Minha Loja Conectada custa **uma chamada por produto**, com
 * teto de **60 por minuto** para o token todo. Três por pergunta deixa ~20
 * perguntas por minuto — folgado para esta operação — e evita que uma busca
 * larga ("capa") gaste a cota sozinha e derrube a sincronização junto.
 *
 * Três e não um porque o cliente costuma perguntar por uma peça e receber
 * variações parecidas; responder sobre a primeira e ficar calado sobre as
 * outras duas seria pior do que não responder.
 */
const MAX_CONSULTAS_DE_UNIDADE = 3;

/**
 * Quanto a busca do agente espera pelas outras unidades antes de responder
 * com o que tem. O agente aborta a chamada inteira em 8 s; 4 s deixa folga
 * para a rede e para o resto da resposta. Ver o bloco do `Promise.race`.
 */
const ORCAMENTO_OUTRAS_UNIDADES_MS = 4000;

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Consulta de produtos para o agente de IA responder o cliente.
 *
 * Uso típico: o cliente pergunta "vocês têm tela de iPhone 11? quanto custa?",
 * e o agente precisa de uma resposta que não seja invenção.
 *
 * ## Somente leitura, e isso é decisão de projeto
 *
 * O agente NÃO movimenta estoque. Um modelo que erra a quantidade corrompe o
 * saldo em silêncio, e não há ganho: a baixa acontece pela O.S., que uma
 * pessoa controla. Se um dia existir escrita, ela não deve morar aqui.
 *
 * ## Todos os termos precisam bater, em qualquer ordem
 *
 * Um `ILIKE '%tela iphone 11%'` casaria "Tela iPhone 11 Original" mas NÃO
 * "iPhone 11 — tela original", porque exige a frase inteira na mesma ordem. O
 * cliente não escreve como o cadastro; ele escreve como fala.
 *
 * Aqui a busca quebra em palavras e exige TODAS, em qualquer posição e em
 * qualquer um dos campos (nome, código, categoria). É a diferença entre o
 * agente achar a peça e dizer ao cliente que a loja não tem.
 *
 * ## Acento não conta, nos dois sentidos
 *
 * "camera" acha "CÂMERA" e "câmera" acha "CAMERA". Quem digita é o cliente
 * pelo WhatsApp, e ele não acentua; quem cadastrou acentuou às vezes. No
 * catálogo da Tupã, dos 95 produtos que falam de "botão", 81 estão escritos
 * "BOTAO" e 14 com til — com busca sensível a acento, cada grafia esconde a
 * outra. Ver `helpers/buscaSemAcento`.
 */
const SearchProductsForAgentService = async ({
  whatsappId,
  q,
  modelo,
  peca,
  quantidade = true,
  limit
}: Request): Promise<ProdutoParaAgente[]> => {
  /*
   * Cada termo vem com as variantes que valem por ele — "dock de carga" é
   * "C-C FLEX" na Alfa e "CONECTOR DE CARGA" na Tupã. Ver `termosDeBusca`.
   */
  const termos = termosDeBusca(String(q || ""));

  /*
   * Busca vazia é ERRO, não lista vazia.
   *
   * Devolver `[]` faria o agente dizer "não temos" para uma pergunta que ele
   * nunca chegou a fazer — e o cliente sairia achando que a loja não trabalha
   * com aquilo. "Não encontrei" e "não perguntei direito" são coisas
   * diferentes, e quem chama precisa saber qual das duas aconteceu.
   */
  if (!termos.length) {
    throw new AppError("ERR_PRODUCT_QUERY_REQUIRED", 400);
  }

  const whatsapp = await Whatsapp.findByPk(whatsappId);

  if (!whatsapp) {
    throw new AppError("ERR_NO_WHATSAPP_FOUND", 404);
  }

  const teto = Math.min(Number(limit) || LIMITE_PADRAO, LIMITE_MAXIMO);

  const produtos = await Product.findAll({
    where: {
      // A empresa vem da CONEXÃO, nunca do que o chamador mandou: é o que
      // impede um token de uma loja ler o catálogo de outra.
      companyId: whatsapp.companyId,
      active: true,
      [Op.and]: termos.map(variantes => ({
        // As variantes já vêm normalizadas e são comparadas contra as colunas
        // também normalizadas — por isso `Op.like` e não `Op.iLike`: o
        // `lower` já aconteceu dos dois lados. Basta UMA variante bater.
        [Op.or]: variantes.flatMap(padroesDaVariante).flatMap(procurado => {
            return [
            Sequelize.where(colunaSemAcento("name"), { [Op.like]: procurado }),
            Sequelize.where(colunaSemAcento("sku"), { [Op.like]: procurado }),
            Sequelize.where(colunaSemAcento("category"), {
              [Op.like]: procurado
            }),
            /*
             * A lista de modelos também conta como campo de busca: quando
             * alguém corrige `compatibleModels` no painel sem mexer no nome,
             * a peça tem de aparecer para o termo corrigido. JSONB não entra
             * no `translate` direto — daí o cast para texto, com o mesmo mapa
             * de acentos dos outros campos.
             */
            Sequelize.where(
              Sequelize.fn(
                "translate",
                Sequelize.fn(
                  "lower",
                  Sequelize.cast(Sequelize.col("compatibleModels"), "text")
                ),
                ACENTOS_DE,
                ACENTOS_PARA
              ),
              { [Op.like]: procurado }
            )
          ];
        })
      }))
    },
    /*
     * Quem tem em estoque primeiro: se há duas telas parecidas e só uma está
     * disponível, é ela que interessa ao cliente agora.
     *
     * Empatados no saldo local (quase sempre em zero, nesta base), desempata
     * quem tem na OUTRA unidade — "não tenho aqui, mas trago" é uma resposta
     * melhor do que "não tenho", e sem isto a peça transferível se perdia
     * abaixo do teto de 10 resultados.
     *
     * `NULLS LAST` explícito porque no Postgres o padrão do `DESC` é NULLS
     * FIRST: sem ele, produto NUNCA consultado (coluna nula) subiria na frente
     * de quem comprovadamente tem 8 na outra loja.
     */
    order: [
      ["stock", "DESC"],
      Sequelize.literal('"stockOtherUnits" DESC NULLS LAST'),
      ["name", "ASC"]
    ],
    limit: teto
  });

  const modeloPedido = String(modelo || "").trim();
  const pecaPedida = String(peca || "").trim();

  /*
   * A loja CONTROLA quantidade? (2026-10-09, Infotec)
   *
   * Loja que nunca lançou saldo tem `stock = 0` em TODO o catálogo. Sem esta
   * checagem, `saldo > 0` virava `available: false` em 100% dos itens (21
   * consultas na semana, e a equipe vendia os mesmos produtos): o agente avisava
   * "sem estoque" e deixava o lead esperando o humano. Zero em todo lugar não
   * quer dizer "em falta", quer dizer "ninguém conta". Então: se NENHUM produto
   * ativo da empresa tem saldo positivo, a disponibilidade é DESCONHECIDA
   * (`available: null`), não falsa, e o saldo nem sai na resposta.
   *
   * Uma leitura barata (1 linha, `LIMIT 1`) por busca.
   */
  /*
   * Só os produtos SEM decisão própria (`tracksStock` nulo) definem a regra da
   * empresa (2026-11-09). O acessório com saldo real (`true`) não pode fazer a
   * peça por encomenda (`false`) virar "em falta" — que é o motivo de a coluna
   * existir. Em loja que nunca usou `stockGroups`, todo produto é nulo e a
   * conta é a mesma de antes.
   */
  const controlaEstoque =
    produtos.some(
      p =>
        p.type !== "servico" &&
        (p.tracksStock ?? null) === null &&
        numero(p.stock) > 0
    ) ||
    !!(await Product.findOne({
      attributes: ["id"],
      where: {
        companyId: whatsapp.companyId,
        active: true,
        type: { [Op.ne]: "servico" },
        tracksStock: null,
        stock: { [Op.gt]: 0 }
      } as any,
      raw: true
    }));

  /** O saldo DESTE produto vale? A decisão própria vence a da empresa. */
  const controla = (p: Product): boolean =>
    p.type !== "servico" &&
    (p.tracksStock === true ||
      ((p.tracksStock ?? null) === null && controlaEstoque));

  /*
   * Quem está zerado AQUI pode estar cheio na outra unidade.
   *
   * A consulta acontece só para o que responderia "não temos" — é o único
   * caso em que a resposta ao cliente muda. Produto com saldo local já é um
   * "temos", e gastar chamada para descobrir que a outra unidade também tem
   * não acrescenta nada à frase que o agente vai dizer.
   *
   * Nunca somado ao saldo local: o cliente que vem buscar encontra o que está
   * NESTA prateleira. "Tenho 8 na outra unidade, posso transferir" é uma
   * resposta honesta; "temos 8" seria uma viagem perdida.
   */
  const porUnidade = new Map<number, ResultadoDasOutrasUnidades>();

  // Sem controle de quantidade, "zerado" não significa nada: não gasta a cota
  // do Minha Loja Conectada perguntando pelas outras unidades.
  const zerados = produtos
    .filter(p => controla(p) && numero(p.stock) <= 0)
    .slice(0, MAX_CONSULTAS_DE_UNIDADE);

  /*
   * Em PARALELO e com ORÇAMENTO de tempo (2026-09-03).
   *
   * Eram três chamadas em série, cada uma com o timeout de 30 s do axios: no
   * pior caso a busca segurava a resposta por 90 s. O agente de IA aborta em
   * 8 s, e no dia 03/09 isso virou cinco "a consulta do estoque demorou,
   * vou passar pro pessoal da loja" com a peça na prateleira — o banco
   * responde em 17 ms; quem demorava era o Minha Loja Conectada.
   *
   * Paralelo não muda a conta da cota (60/min é por chamada, não por
   * simultaneidade). O orçamento é o que garante a resposta: quem não voltou
   * a tempo NÃO é cancelado — termina em segundo plano e grava a coluna
   * `stockOtherUnits`, que a próxima pergunta já lê do banco. A resposta de
   * agora sai com a coluna do job das 3h, que é a mesma informação de ontem.
   */
  await Promise.race([
    Promise.all(
      zerados.map(produto =>
        ConsultarOutrasUnidadesService({
          companyId: whatsapp.companyId,
          product: produto
        })
          .then(resultado => porUnidade.set(produto.id, resultado))
          .catch(err =>
            logger.warn(
              `[MLC] outras unidades de ${produto.sku} falharam na busca do agente: ${err?.message}`
            )
          )
      )
    ),
    new Promise<void>(resolve => {
      setTimeout(resolve, ORCAMENTO_OUTRAS_UNIDADES_MS).unref?.();
    })
  ]);

  return produtos.map(produto => {
    const saldo = numero(produto.stock);

    // Serviço não tem prateleira: mão de obra nunca está "em falta".
    // `null` = a loja não controla quantidade: não dá pra afirmar nem "tem" nem
    // "em falta" (ver `controlaEstoque`).
    const disponivel: boolean | null =
      produto.type === "servico" ? true : controla(produto) ? saldo > 0 : null;

    /*
     * O saldo das outras unidades vem de DOIS lugares, nesta ordem:
     *
     * 1. a consulta ao vivo, quando este produto foi um dos (no máximo três)
     *    zerados que valeu a pena perguntar agora;
     * 2. a coluna `stockOtherUnits`, preenchida pelo job das 3h.
     *
     * A coluna é o que faz o número sair para TODOS os resultados, e não só
     * para os três consultados: ela não custa chamada nenhuma. Antes disto, o
     * agente recebia a informação para três produtos e ficava mudo sobre os
     * outros sete da mesma resposta — o que lia como "esse não tem em lugar
     * nenhum", quando na verdade ninguém tinha perguntado.
     */
    const aoVivo = porUnidade.get(produto.id);

    const foraDaUnidade =
      aoVivo && aoVivo.outras !== null
        ? aoVivo.outras
        : produto.stockOtherUnits === null ||
          produto.stockOtherUnits === undefined
        ? null
        : numero(produto.stockOtherUnits);

    /*
     * Só afirma sobre a outra unidade quando há número. Produto nunca
     * consultado (coluna nula, e não sorteado para a consulta ao vivo) não
     * ganha o campo: o agente não deve dizer "não tem em outra unidade"
     * quando o que houve foi ninguém ter perguntado.
     */
    const temFora = foraDaUnidade !== null && produto.type !== "servico";

    /*
     * `null` = sem lista extraída, e aí o campo NEM SAI na resposta: "não
     * sei" não pode virar `false`, senão peça certa ainda sem backfill
     * sumiria da cotação do agente.
     */
    const serve = modeloPedido
      ? pecaServeModelo(modeloPedido, produto.compatibleModels)
      : null;

    /*
     * Mesmo desenho do `exactModel`, mas para a PEÇA — e sem depender de
     * backfill: sai do NOME do item, que sempre existe. Ver `pecaServeTipo`.
     */
    const mesmaPeca = pecaPedida
      ? pecaServeTipo(pecaPedida, produto.name)
      : null;

    return {
      ...(serve !== null ? { exactModel: serve } : {}),
      ...(mesmaPeca !== null ? { exactPart: mesmaPeca } : {}),
      name: produto.name,
      sku: produto.sku || null,
      unit: produto.unit,
      price: numero(produto.salePrice),
      available: disponivel,
      // Só saem quando existem: em todo o resto do catálogo são nulos, e um
      // campo vazio em cada linha seria ruído no prompt do agente.
      ...(produto.priceText ? { priceText: produto.priceText } : {}),
      ...(produto.leadTime ? { leadTime: produto.leadTime } : {}),
      /*
       * O saldo desta unidade sai por PADRÃO desde 2026-08-18.
       *
       * Era o contrário, com o argumento de que "temos 3 unidades" convida o
       * cliente a pedir para separar uma. A régua estava errada: quem recebe
       * esta resposta é o agente da PRÓPRIA loja, e o que ele conta ao cliente
       * é decisão do prompt dele, não desta API. Esconder o número do dono do
       * estoque não protegia ninguém — só deixava o agente sem saber se dava
       * para vender uma peça ou quarenta.
       *
       * `quantidade=false` devolve o comportamento antigo, para quem quiser.
       *
       * Serviço continua sem saldo em qualquer caso: mão de obra não acaba.
       */
      ...(quantidade && controla(produto) ? { quantity: saldo } : {}),

      ...(temFora
        ? {
            availableOtherUnits: numero(foraDaUnidade) > 0,
            /*
             * Os DOIS números seguem a mesma flag, e ela nasce ligada: a
             * frase que o agente precisa dizer é inteira — "tenho 2 aqui e
             * mais 8 na outra unidade". Uma régua para cada número deixaria a
             * resposta pela metade, que foi o que aconteceu na prática.
             *
             * O NOME da filial não sai por aqui, de propósito. Ele não é
             * gravado (seria o mesmo número de `stockOtherUnits` guardado
             * duas vezes), então viria só nas consultas novas e desapareceria
             * nas que caem no cache de 120s — o agente diria "na Tigre Cell"
             * numa pergunta e "em outra unidade" na seguinte, sem nada ter
             * mudado. Campo que aparece e some conforme o cache é pior do que
             * campo que não existe. O nome continua saindo no painel, onde o
             * botão força consulta nova sempre.
             */
            ...(quantidade
              ? { quantityOtherUnits: numero(foraDaUnidade) }
              : {})
          }
        : {})
    };
  });
};

export default SearchProductsForAgentService;
