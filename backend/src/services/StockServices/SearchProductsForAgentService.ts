import { Op, Sequelize } from "sequelize";

import AppError from "../../errors/AppError";
import { colunaSemAcento, semAcento } from "../../helpers/buscaSemAcento";
import Product from "../../models/Product";
import Whatsapp from "../../models/Whatsapp";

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
}

const LIMITE_PADRAO = 10;
const LIMITE_MAXIMO = 25;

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

  return produtos.map(produto => {
    const saldo = numero(produto.stock);

    // Serviço não tem prateleira: mão de obra nunca está "em falta".
    const disponivel = produto.type === "servico" || saldo > 0;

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
      ...(quantidade && produto.type !== "servico" ? { quantity: saldo } : {})
    };
  });
};

export default SearchProductsForAgentService;
