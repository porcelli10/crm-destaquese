import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import Product from "../../models/Product";
import PurchaseItem from "../../models/PurchaseItem";

/**
 * Apaga produto do catálogo — de verdade, não desativa.
 *
 * É o mesmo caminho para um item e para uma seleção inteira: a tela manda
 * sempre uma lista. Duas implementações divergiriam justamente no que é
 * silencioso — uma conferindo a compra e a outra não —, e a divergência
 * apareceria como "apaguei um a um e deu certo; em massa sumiu a compra".
 *
 * O QUE VAI JUNTO, e o que fica:
 *
 * - **Movimentos de estoque**: apagados (`ON DELETE CASCADE` em
 *   `StockMovements.productId`). Extrato de produto inexistente não se lê.
 * - **Item de O.S.**: FICA. `ServiceOrderItems.productId` é `SET NULL` e a
 *   `description` é o que sai no PDF — a ordem antiga continua legível, só
 *   perde o custo que alimentava o relatório de margem.
 * - **Item de compra**: seria apagado pelo `CASCADE`, e por isso o produto
 *   citado numa compra NÃO é apagado (ver abaixo).
 *
 * Medido em produção em 2026-08-19: 5.065 produtos, 9.612 movimentos, **zero**
 * itens de O.S. com produto vinculado e **zero** itens de compra. Hoje nada
 * está preso; a trava existe para o dia em que estiver.
 */

/** Único motivo por ora, mas nomeado: a tela escreve a frase a partir dele. */
export type MotivoDeBloqueio = "em_compra";

export interface ProdutoBloqueado {
  id: number;
  name: string;
  motivo: MotivoDeBloqueio;
}

export interface ResultadoDaRemocao {
  apagados: number;
  /** Existiam, e não foram apagados. A tela diz o porquê de cada um. */
  bloqueados: ProdutoBloqueado[];
  /** Já não existiam (ou são de outra empresa). Não é erro: alguém apagou antes. */
  naoEncontrados: number;
}

interface Request {
  ids: unknown;
  companyId: number;
}

const idsValidos = (ids: unknown): number[] => {
  if (!Array.isArray(ids)) return [];

  const numeros = ids
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0);

  return [...new Set(numeros)];
};

const RemoverProdutosService = async ({
  ids,
  companyId
}: Request): Promise<ResultadoDaRemocao> => {
  const alvos = idsValidos(ids);

  /*
   * Lista vazia é ERRO, não "apaguei zero". Um `DELETE` que responde sucesso
   * sem ter feito nada esconde o bug de quem chamou — a mesma régua da busca
   * vazia do agente de IA.
   */
  if (!alvos.length) {
    throw new AppError("ERR_NO_PRODUCT_SELECTED", 400);
  }

  /*
   * O `companyId` no `where` é o que impede apagar o catálogo de outra
   * empresa mandando id na mão. Ele volta em TODAS as consultas daqui para
   * baixo, inclusive no `destroy`.
   */
  const produtos = await Product.findAll({
    where: { id: { [Op.in]: alvos }, companyId },
    attributes: ["id", "name"]
  });

  const naoEncontrados = alvos.length - produtos.length;

  if (!produtos.length) {
    return { apagados: 0, bloqueados: [], naoEncontrados };
  }

  const encontrados = produtos.map(p => p.id);

  /*
   * `PurchaseItems.productId` é `CASCADE` e obrigatório: apagar o produto
   * apagaria a LINHA da compra, e o total daquela compra deixaria de bater
   * com a soma dos itens — em silêncio, meses depois de alguém conferir a
   * nota do fornecedor.
   *
   * Por isso este produto não é apagado. Desativar continua disponível e
   * resolve o que o lojista queria (sumir do catálogo e do orçamento).
   */
  const itensDeCompra = await PurchaseItem.findAll({
    where: { productId: { [Op.in]: encontrados } },
    attributes: ["productId"],
    group: ["productId"]
  });

  const emCompra = new Set(itensDeCompra.map(item => item.productId));

  const bloqueados: ProdutoBloqueado[] = produtos
    .filter(p => emCompra.has(p.id))
    .map(p => ({ id: p.id, name: p.name, motivo: "em_compra" as const }));

  const apagaveis = encontrados.filter(id => !emCompra.has(id));

  if (!apagaveis.length) {
    return { apagados: 0, bloqueados, naoEncontrados };
  }

  const apagados = await Product.destroy({
    where: { id: { [Op.in]: apagaveis }, companyId }
  });

  logger.info(
    `[estoque] empresa ${companyId}: ${apagados} produto(s) apagado(s), ` +
      `${bloqueados.length} bloqueado(s) por estarem em compra, ` +
      `${naoEncontrados} já não existia(m)`
  );

  return { apagados, bloqueados, naoEncontrados };
};

export default RemoverProdutosService;
