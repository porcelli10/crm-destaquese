import { literal, Op } from "sequelize";

import AppError from "../../errors/AppError";
import Product from "../../models/Product";
import StockMovement from "../../models/StockMovement";

export type TipoDeMovimento = "entrada" | "saida" | "ajuste";

interface Request {
  companyId: number;
  productId: number;
  type: TipoDeMovimento;
  /** Sempre positiva. Em "ajuste", é o saldo QUE PASSA A VALER. */
  quantity: number;
  unitCost?: number | null;
  reason?: string | null;
  userId?: number | null;
  serviceOrderId?: number | null;
  purchaseId?: number | null;
  saleId?: number | null;
  /**
   * Deixa o saldo ficar negativo em vez de recusar.
   *
   * Vale só para a baixa automática da O.S.: recusar ali travaria o conserto
   * por causa de um cadastro incompleto, e o saldo negativo é justamente o
   * sinal de que faltou dar entrada em alguma coisa. Movimento feito à mão
   * NUNCA usa isto — quem digita o número está afirmando que contou.
   */
  permitirNegativo?: boolean;
}

export interface ResultadoDoMovimento {
  ok: boolean;
  motivo?: "sem_saldo" | "produto_nao_encontrado" | "servico_nao_tem_saldo";
  saldoDepois?: number;
  movement?: StockMovement;
}

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Único caminho que altera `Products.stock`.
 *
 * ## Por que o UPDATE é condicional
 *
 * É a mesma trava do cupom da roleta e do campo fixado da ficha, e pelo mesmo
 * motivo: ler o saldo, comparar em JavaScript e gravar deixa uma janela entre
 * a leitura e a escrita. Dois atendentes dando baixa na última peça ao mesmo
 * tempo — ou a baixa automática de duas O.S. aprovadas no mesmo segundo —
 * passariam os dois pela comparação e o saldo terminaria negativo.
 *
 * `UPDATE ... WHERE stock >= :qty` resolve no banco: quem chegar depois afeta
 * ZERO linhas e desiste. Não troque por `produto.stock -= x; produto.save()`.
 *
 * ## Por que `returning` e não `reload`
 *
 * O saldo gravado no razão (`balanceAfter`) precisa ser o valor exato
 * resultante DESTE movimento. Um `reload()` depois do update leria o saldo já
 * alterado por outra transação concorrente, e o extrato mostraria uma conta
 * que não fecha. `returning: true` traz o valor da própria linha atualizada.
 */
const MoveStockService = async ({
  companyId,
  productId,
  type,
  quantity,
  unitCost,
  reason,
  userId,
  serviceOrderId,
  purchaseId,
  saleId,
  permitirNegativo = false
}: Request): Promise<ResultadoDoMovimento> => {
  const qtd = numero(quantity);

  if (!["entrada", "saida", "ajuste"].includes(type)) {
    throw new AppError("ERR_INVALID_STOCK_MOVEMENT_TYPE");
  }

  /*
   * Em entrada e saída a direção está no TIPO, então o número é sempre
   * positivo — negativo ali seria erro de quem chamou.
   *
   * "ajuste" é outra coisa: ele informa o saldo QUE PASSA A VALER, e uma
   * origem que controla estoque pode dizer **-2** com toda a razão (peça
   * vendida sem entrada registrada). Recusar transforma um saldo negativo
   * legítimo em zero e ainda relata falha: foi o que aconteceu com 155 itens
   * da Tupã na sincronização de 2026-08-19.
   *
   * Só quem declara `permitirNegativo` recebe isso — a sincronização, que
   * espelha a origem. O movimento feito à mão continua recusando: quem digita
   * o número na tela está afirmando que contou.
   */
  if (qtd < 0 && !(type === "ajuste" && permitirNegativo)) {
    throw new AppError("ERR_STOCK_QUANTITY_MUST_BE_POSITIVE");
  }

  const product = await Product.findOne({ where: { id: productId, companyId } });

  if (!product) {
    return { ok: false, motivo: "produto_nao_encontrado" };
  }

  /*
   * Serviço não tem prateleira: mão de obra não acaba. Movimentar um serviço
   * criaria um saldo que não significa nada e apareceria no alerta de estoque
   * mínimo como se faltasse alguma coisa.
   */
  if (product.type === "servico") {
    return { ok: false, motivo: "servico_nao_tem_saldo" };
  }

  const saldoAtual = numero(product.stock);

  /*
   * "ajuste" é contagem física: a quantidade informada é o saldo que passa a
   * valer, e o razão guarda a DIFERENÇA aplicada. Registrar o valor absoluto
   * como se fosse movimento faria a soma do extrato divergir do saldo.
   */
  const delta = type === "entrada" ? qtd : type === "saida" ? -qtd : qtd - saldoAtual;

  if (delta === 0) {
    // Ajuste que não muda nada não vira linha no extrato: poluir o histórico
    // com "nada aconteceu" atrapalha quem procura o que aconteceu.
    return { ok: true, saldoDepois: saldoAtual };
  }

  const precisaDeSaldo = delta < 0 && !permitirNegativo;

  const [, linhas] = await Product.update(
    { stock: literal(`stock + ${delta}`) as any },
    {
      where: {
        id: product.id,
        companyId,
        ...(precisaDeSaldo ? { stock: { [Op.gte]: Math.abs(delta) } } : {})
      },
      returning: true
    } as any
  );

  const atualizadas: any[] = Array.isArray(linhas) ? linhas : [];

  if (!atualizadas.length) {
    return { ok: false, motivo: "sem_saldo", saldoDepois: saldoAtual };
  }

  const saldoDepois = numero(atualizadas[0].stock);

  const movement = await StockMovement.create({
    companyId,
    productId: product.id,
    type,
    // O razão guarda o módulo; a direção está no tipo.
    quantity: Math.abs(delta),
    balanceAfter: saldoDepois,
    unitCost: unitCost === undefined || unitCost === null ? null : numero(unitCost),
    reason: reason || null,
    userId: userId || null,
    serviceOrderId: serviceOrderId || null,
    purchaseId: purchaseId || null,
    saleId: saleId || null
  } as any);

  return { ok: true, saldoDepois, movement };
};

export default MoveStockService;
