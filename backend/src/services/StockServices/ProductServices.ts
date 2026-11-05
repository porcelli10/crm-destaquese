import { Op, Sequelize, WhereOptions, col } from "sequelize";
import * as Yup from "yup";

import AppError from "../../errors/AppError";
import { colunaSemAcento } from "../../helpers/buscaSemAcento";
import Product from "../../models/Product";
import StockMovement from "../../models/StockMovement";
import User from "../../models/User";
import { extrairModelos } from "./extrairModelos";
import { padroesDaVariante, termosDeBusca } from "./termosDeBusca";

/*
 * Campos que o cliente pode gravar. `stock` NÃO está aqui de propósito: saldo
 * só muda por `MoveStockService`, que registra o porquê no razão. Um PUT que
 * aceitasse `stock` deixaria o extrato mentindo — o saldo mudaria e não
 * haveria linha explicando.
 */
const CAMPOS_GRAVAVEIS = [
  "name",
  "sku",
  "barcode",
  "category",
  "unit",
  "costPrice",
  "salePrice",
  "minStock",
  "type",
  "ncm",
  "origin",
  "notes",
  "active",
  "compatibleModels"
];

/**
 * Preenche `compatibleModels` a partir do nome quando o chamador não mandou o
 * campo explicitamente. Extração com confiança BAIXA grava nulo — que
 * significa "para revisão", nunca "não serve nada" — porque uma lista errada
 * aqui faria o agente de IA negar peça que está na prateleira.
 */
const aplicarModelosDoNome = (payload: any): any => {
  if (payload.compatibleModels !== undefined || payload.name === undefined) {
    return payload;
  }

  const extracao = extrairModelos(payload.name);

  return {
    ...payload,
    compatibleModels: extracao.confianca === "alta" ? extracao.modelos : null
  };
};

const schema = Yup.object().shape({
  name: Yup.string().required("ERR_PRODUCT_NAME_REQUIRED").min(2)
});

const limpar = (data: any): any => {
  const payload: any = {};
  CAMPOS_GRAVAVEIS.forEach(campo => {
    if (data[campo] !== undefined) payload[campo] = data[campo];
  });

  // String vazia vira nulo: o índice único parcial de `sku` ignora nulo, e
  // duas fichas com sku "" colidiriam sem motivo.
  ["sku", "barcode", "category", "ncm", "origin"].forEach(campo => {
    if (payload[campo] === "") payload[campo] = null;
  });

  // Campo numérico em branco vale o padrão da coluna (0). O formulário nasce
  // com "" em custo, venda e mínimo, e o Postgres recusa "" num DECIMAL
  // ("invalid input syntax for type numeric") — um campo deixado em branco
  // derrubava o cadastro inteiro. Vírgula decimal vira ponto.
  ["costPrice", "salePrice", "minStock"].forEach(campo => {
    if (payload[campo] === undefined) return;
    const bruto = payload[campo];
    if (bruto === null || String(bruto).trim() === "") {
      payload[campo] = 0;
      return;
    }
    const numero = Number(String(bruto).trim().replace(",", "."));
    if (!Number.isFinite(numero)) {
      throw new AppError("Custo, preço de venda e estoque mínimo precisam ser números.");
    }
    payload[campo] = numero;
  });

  return payload;
};

const skuJaUsado = async (
  companyId: number,
  sku: string,
  ignorarId?: number
): Promise<boolean> => {
  if (!sku) return false;

  const existente = await Product.findOne({
    where: {
      companyId,
      sku,
      ...(ignorarId ? { id: { [Op.ne]: ignorarId } } : {})
    }
  });

  return Boolean(existente);
};

export const createProduct = async (
  data: any,
  companyId: number
): Promise<Product> => {
  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const payload = aplicarModelosDoNome(limpar(data));

  /*
   * A checagem aqui é conveniência: quem garante é o índice único parcial no
   * banco. Duas requisições simultâneas com o mesmo sku passariam as duas por
   * este `findOne` — e a segunda morreria no índice, que é o certo.
   */
  if (await skuJaUsado(companyId, payload.sku)) {
    throw new AppError("ERR_PRODUCT_SKU_ALREADY_EXISTS");
  }

  return Product.create({ ...payload, companyId } as any);
};

export const updateProduct = async (
  id: string | number,
  data: any,
  companyId: number
): Promise<Product> => {
  const product = await Product.findOne({ where: { id, companyId } });

  if (!product) {
    throw new AppError("ERR_NO_PRODUCT_FOUND", 404);
  }

  let payload = limpar(data);

  // Renomeou a peça? A lista de modelos era do nome antigo — re-extrai (ou
  // volta a nulo/revisão), senão a busca do agente responderia pelo passado.
  if (payload.name !== undefined && payload.name !== product.name) {
    payload = aplicarModelosDoNome(payload);
  }

  if (payload.sku && (await skuJaUsado(companyId, payload.sku, product.id))) {
    throw new AppError("ERR_PRODUCT_SKU_ALREADY_EXISTS");
  }

  await product.update(payload);

  return product.reload();
};

export const showProduct = async (
  id: string | number,
  companyId: number
): Promise<Product> => {
  const product = await Product.findOne({ where: { id, companyId } });

  if (!product) {
    throw new AppError("ERR_NO_PRODUCT_FOUND", 404);
  }

  return product;
};

interface ListaRequest {
  companyId: number;
  searchParam?: string;
  category?: string;
  onlyActive?: boolean;
  /** Só o que está abaixo do mínimo. É a tela de "o que preciso comprar". */
  belowMin?: boolean;
  /**
   * Só peças (serviço fica de fora). É o "Puxar peça do estoque" da O.S.
   * Peça ZERADA entra de propósito: a oficina orça a peça que vai encomendar,
   * e a baixa pela O.S. aceita saldo negativo.
   */
  onlyParts?: boolean;
  pageNumber?: string | number;
  /** Itens por página, escolhido na tela. Ver `tamanhoDaPagina`. */
  pageSize?: string | number;
}

/** Padrão histórico da tela. Mexer aqui muda o que quem não escolhe recebe. */
export const PAGINA_PADRAO = 20;

/**
 * Teto de itens por página.
 *
 * 100 e não "o que a tela pedir": o número vem da query string, e um
 * `pageSize=999999` faria o servidor montar o catálogo inteiro num JSON só —
 * são 5.059 produtos na maior base. A tela oferece 20, 50 e 100.
 *
 * Isto NÃO tem relação com o limite da consulta do agente de IA
 * (`SearchProductsForAgentService`, 10 por padrão e 25 no máximo): são
 * serviços diferentes, para leitores diferentes.
 */
export const PAGINA_MAXIMA = 100;

const tamanhoDaPagina = (pageSize?: string | number): number => {
  const n = Number(pageSize);
  if (!Number.isFinite(n) || n < 1) return PAGINA_PADRAO;
  return Math.min(Math.floor(n), PAGINA_MAXIMA);
};

export const listProducts = async ({
  companyId,
  searchParam,
  category,
  onlyActive,
  belowMin,
  onlyParts,
  pageNumber = 1,
  pageSize
}: ListaRequest) => {
  const where: WhereOptions = { companyId };

  if (onlyActive) (where as any).active = true;
  if (category) (where as any).category = category;

  const termos = termosDeBusca(String(searchParam || ""));

  if (termos.length) {
    /*
     * Todas as palavras precisam bater, em qualquer ordem — a mesma régua da
     * consulta do agente (`SearchProductsForAgentService`).
     *
     * Até 2026-09-15 a tela casava a FRASE inteira, com o argumento de que
     * quem olha o próprio cadastro digita como cadastrou. Não digita: na Tupã
     * há 15 produtos com "dock" no nome, e "dock carga" achava ZERO — o
     * cadastro é "CARCAÇA C/ DOCK DE CARGA" ou "DOCK DE CARGA IPHONE 11". O
     * lojista concluía que a peça não existia, com dez delas na prateleira.
     *
     * E a palavra pode nem estar no cadastro: na Alfa o conector de carga é
     * "C-C FLEX <modelo>", e "dock" não aparece em nenhum dos 2.446 itens.
     * `termosDeBusca` expande cada termo nas variantes que a loja e o cliente
     * usam para a mesma peça — dentro do termo basta UMA (OR), entre os
     * termos valem TODOS (AND).
     *
     * Acento não conta, nos dois sentidos, pelo mesmo helper: dos 95 produtos
     * da Tupã que falam de "botão", 81 estão escritos "BOTAO" e 14 com til.
     *
     * `Op.like` e não `Op.iLike`: o `lower` já está dentro do
     * `colunaSemAcento`, dos dois lados da comparação.
     */
    (where as any)[Op.and] = termos.map(variantes => ({
      [Op.or]: variantes.flatMap(padroesDaVariante).flatMap(procurado => {
        return [
          Sequelize.where(colunaSemAcento("name"), { [Op.like]: procurado }),
          Sequelize.where(colunaSemAcento("sku"), { [Op.like]: procurado }),
          Sequelize.where(colunaSemAcento("barcode"), { [Op.like]: procurado }),
          Sequelize.where(colunaSemAcento("category"), { [Op.like]: procurado })
        ];
      })
    }));
  }

  if (belowMin) {
    /*
     * `minStock > 0` faz parte da condição: zero significa "não me avise", e
     * sem isso todo produto zerado sem mínimo definido apareceria como falta.
     *
     * A comparação entre DUAS COLUNAS não sai do operador do Sequelize — ele
     * trataria `"minStock"` como valor literal. Daí o `col()`, que gera
     * `stock <= "minStock"` em SQL.
     */
    (where as any)[Op.and] = [
      ...(((where as any)[Op.and] as any[]) || []),
      { minStock: { [Op.gt]: 0 } },
      { stock: { [Op.lte]: col("minStock") } } as any
    ];
  }

  if (onlyParts) {
    (where as any)[Op.and] = [
      ...(((where as any)[Op.and] as any[]) || []),
      { type: { [Op.ne]: "servico" } }
    ];
  }

  const limit = tamanhoDaPagina(pageSize);
  const pagina = Math.max(1, Math.floor(Number(pageNumber)) || 1);
  const offset = limit * (pagina - 1);

  const { count, rows: products } = await Product.findAndCountAll({
    where,
    limit,
    offset,
    order: [["name", "ASC"]]
  });

  /*
   * `pageSize` volta na resposta porque o valor que valeu pode não ser o
   * pedido (teto de 100): a tela precisa desenhar o seletor com o que o
   * servidor realmente usou, senão ela diz "100 por página" mostrando outra
   * coisa.
   *
   * `hasMore` continua para quem já dependia dele.
   */
  return {
    products,
    count,
    pageSize: limit,
    hasMore: count > offset + products.length
  };
};

/**
 * Desativa. NÃO apaga.
 *
 * O produto aparece em O.S. antigas e no razão do estoque; apagar deixaria o
 * histórico órfão e a `ON DELETE CASCADE` do movimento levaria o extrato
 * junto. Exclusão de verdade só faz sentido para quem nunca movimentou —
 * e nesse caso desativar também resolve.
 */
export const deactivateProduct = async (
  id: string | number,
  companyId: number
): Promise<Product> => {
  const product = await Product.findOne({ where: { id, companyId } });

  if (!product) {
    throw new AppError("ERR_NO_PRODUCT_FOUND", 404);
  }

  await product.update({ active: false });

  return product.reload();
};

interface MovimentosRequest {
  companyId: number;
  productId?: string | number;
  serviceOrderId?: string | number;
  pageNumber?: string | number;
}

export const listMovements = async ({
  companyId,
  productId,
  serviceOrderId,
  pageNumber = 1
}: MovimentosRequest) => {
  const where: any = { companyId };
  if (productId) where.productId = productId;
  if (serviceOrderId) where.serviceOrderId = serviceOrderId;

  const limit = 30;
  const offset = limit * (Number(pageNumber) - 1);

  const { count, rows: movements } = await StockMovement.findAndCountAll({
    where,
    limit,
    offset,
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    include: [
      { model: Product, attributes: ["id", "name", "sku", "unit"] },
      { model: User, attributes: ["id", "name"] }
    ]
  });

  return { movements, count, hasMore: count > offset + movements.length };
};
