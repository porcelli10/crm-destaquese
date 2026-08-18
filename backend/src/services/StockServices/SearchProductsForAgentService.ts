import { Op, Sequelize } from "sequelize";

import AppError from "../../errors/AppError";
import { colunaSemAcento, semAcento } from "../../helpers/buscaSemAcento";
import Product from "../../models/Product";
import Whatsapp from "../../models/Whatsapp";
import ConsultarOutrasUnidadesService, {
  ResultadoDasOutrasUnidades
} from "./ConsultarOutrasUnidadesService";

interface Request {
  whatsappId: number | string;
  q?: string;
  /** Expõe o saldo exato. Desligado por padrão — ver o comentário abaixo. */
  quantidade?: boolean;
  limit?: number;
}

export interface ProdutoParaAgente {
  name: string;
  sku: string | null;
  unit: string;
  price: number;
  available: boolean;
  quantity?: number;
  /** Tem em OUTRA unidade da loja. Só vem quando foi possível consultar. */
  availableOtherUnits?: boolean;
  quantityOtherUnits?: number;
  otherUnits?: { unit: string; quantity: number }[];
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
  quantidade = false,
  limit
}: Request): Promise<ProdutoParaAgente[]> => {
  const termos = String(q || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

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
      [Op.and]: termos.map(termo => {
        // O termo é normalizado UMA vez e comparado contra as colunas também
        // normalizadas — por isso `Op.like` e não `Op.iLike`: o `lower` já
        // aconteceu dos dois lados.
        const procurado = `%${semAcento(termo)}%`;

        return {
          [Op.or]: [
            Sequelize.where(colunaSemAcento("name"), { [Op.like]: procurado }),
            Sequelize.where(colunaSemAcento("sku"), { [Op.like]: procurado }),
            Sequelize.where(colunaSemAcento("category"), {
              [Op.like]: procurado
            })
          ]
        };
      })
    },
    // Quem tem em estoque primeiro: se há duas telas parecidas e só uma está
    // disponível, é ela que interessa ao cliente agora.
    order: [
      ["stock", "DESC"],
      ["name", "ASC"]
    ],
    limit: teto
  });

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

  const zerados = produtos
    .filter(p => p.type !== "servico" && numero(p.stock) <= 0)
    .slice(0, MAX_CONSULTAS_DE_UNIDADE);

  for (const produto of zerados) {
    // Em série de propósito: o teto da API é por minuto, e três chamadas em
    // paralelo não chegam mais rápido do que três em fila para quem espera a
    // resposta no WhatsApp.
    // eslint-disable-next-line no-await-in-loop
    const resultado = await ConsultarOutrasUnidadesService({
      companyId: whatsapp.companyId,
      product: produto
    });
    porUnidade.set(produto.id, resultado);
  }

  return produtos.map(produto => {
    const saldo = numero(produto.stock);

    // Serviço não tem prateleira: mão de obra nunca está "em falta".
    const disponivel = produto.type === "servico" || saldo > 0;

    const fora = porUnidade.get(produto.id);
    /*
     * Só afirma sobre a outra unidade quando há número. Sem integração, com a
     * cota estourada ou com produto que não existe lá, o campo simplesmente
     * não vem — o agente não deve dizer "não tem em outra unidade" quando o
     * que houve foi não ter conseguido perguntar.
     */
    const temFora = fora && fora.outras !== null;

    return {
      name: produto.name,
      sku: produto.sku || null,
      unit: produto.unit,
      price: numero(produto.salePrice),
      available: disponivel,
      /*
       * O saldo exato só sai se for pedido.
       *
       * "Temos 3 unidades" convida o cliente a pedir para separar uma e expõe
       * informação de negócio que ele não precisa para decidir. O padrão
       * responde a pergunta que ele fez — tem ou não tem.
       */
      ...(quantidade && produto.type !== "servico" ? { quantity: saldo } : {}),

      ...(temFora
        ? {
            availableOtherUnits: numero(fora!.outras) > 0,
            /*
             * O número e o NOME da unidade seguem a mesma régua do saldo
             * local: só saem com `quantidade=true`. "Temos 8 na loja do
             * centro" expõe posição de estoque e endereço de outra filial —
             * informação de negócio que o cliente não precisa para decidir se
             * vale a pena esperar a transferência.
             */
            ...(quantidade
              ? {
                  quantityOtherUnits: numero(fora!.outras),
                  ...(fora!.detalhe.length
                    ? {
                        otherUnits: fora!.detalhe.map(u => ({
                          unit: u.unidade,
                          quantity: u.quantidade
                        }))
                      }
                    : {})
                }
              : {})
          }
        : {})
    };
  });
};

export default SearchProductsForAgentService;
