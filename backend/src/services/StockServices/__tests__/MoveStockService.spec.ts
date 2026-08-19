// Models mockados por factory (não carrega o Sequelize real / sem banco).
jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/StockMovement", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));

import { Op } from "sequelize";

import MoveStockService from "../MoveStockService";
import Product from "../../../models/Product";
import StockMovement from "../../../models/StockMovement";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 7;
const PRODUTO = 55;

const produto = (stock: number, type = "peca") => ({
  id: PRODUTO,
  companyId: COMPANY,
  stock,
  type
});

// O `returning: true` devolve a linha já atualizada.
const updateOk = (saldoDepois: number) =>
  mock(Product.update).mockResolvedValue([1, [{ id: PRODUTO, stock: saldoDepois }]]);

const updateSemLinhas = () => mock(Product.update).mockResolvedValue([0, []]);

beforeEach(() => {
  jest.clearAllMocks();
  mock(StockMovement.create).mockImplementation(async (d: any) => ({ ...d }));
});

describe("entrada", () => {
  it("soma ao saldo e registra o movimento", async () => {
    mock(Product.findOne).mockResolvedValue(produto(10));
    updateOk(13);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 3,
      unitCost: 25.5,
      reason: "compra"
    });

    expect(r.ok).toBe(true);
    expect(r.saldoDepois).toBe(13);

    const mov = mock(StockMovement.create).mock.calls[0][0];
    expect(mov.type).toBe("entrada");
    expect(mov.quantity).toBe(3);
    expect(mov.balanceAfter).toBe(13);
    expect(mov.unitCost).toBe(25.5);
  });

  it("entrada NÃO exige saldo — o UPDATE vai sem a condição", async () => {
    mock(Product.findOne).mockResolvedValue(produto(0));
    updateOk(5);

    await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 5
    });

    const where = mock(Product.update).mock.calls[0][1].where;
    expect(where.stock).toBeUndefined();
  });
});

describe("saída", () => {
  it("subtrai e exige saldo no PRÓPRIO UPDATE", async () => {
    /*
     * É esta condição que impede saldo negativo com dois atendentes dando
     * baixa ao mesmo tempo. Ler-comparar-gravar deixaria os dois passarem.
     */
    mock(Product.findOne).mockResolvedValue(produto(4));
    updateOk(1);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "saida",
      quantity: 3
    });

    expect(r.ok).toBe(true);

    const where = mock(Product.update).mock.calls[0][1].where;
    expect(where.stock).toEqual({ [Op.gte]: 3 });
  });

  it("zero linhas afetadas = sem saldo, e NADA vai para o razão", async () => {
    mock(Product.findOne).mockResolvedValue(produto(1));
    updateSemLinhas();

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "saida",
      quantity: 5
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("sem_saldo");
    // Movimento sem efeito no saldo faria a soma do extrato divergir.
    expect(StockMovement.create).not.toHaveBeenCalled();
  });

  it("com permitirNegativo, a condição de saldo some", async () => {
    // Só a baixa automática da O.S. usa isso: recusar travaria o conserto por
    // um cadastro incompleto.
    mock(Product.findOne).mockResolvedValue(produto(1));
    updateOk(-4);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "saida",
      quantity: 5,
      permitirNegativo: true
    });

    expect(r.ok).toBe(true);
    expect(r.saldoDepois).toBe(-4);
    expect(mock(Product.update).mock.calls[0][1].where.stock).toBeUndefined();
  });
});

describe("ajuste (contagem física)", () => {
  it("a quantidade é o saldo QUE PASSA A VALER, e o razão guarda a diferença", async () => {
    mock(Product.findOne).mockResolvedValue(produto(10));
    updateOk(7);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "ajuste",
      quantity: 7,
      reason: "inventário"
    });

    expect(r.saldoDepois).toBe(7);
    // Gravar 7 como movimento faria a soma do extrato não bater com o saldo.
    expect(mock(StockMovement.create).mock.calls[0][0].quantity).toBe(3);
  });

  it("ajuste para MAIS não exige saldo", async () => {
    mock(Product.findOne).mockResolvedValue(produto(2));
    updateOk(9);

    await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "ajuste",
      quantity: 9
    });

    expect(mock(Product.update).mock.calls[0][1].where.stock).toBeUndefined();
  });

  it("ajuste que não muda nada não vira linha no extrato", async () => {
    mock(Product.findOne).mockResolvedValue(produto(5));

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "ajuste",
      quantity: 5
    });

    expect(r.ok).toBe(true);
    expect(Product.update).not.toHaveBeenCalled();
    expect(StockMovement.create).not.toHaveBeenCalled();
  });
});

describe("recusas", () => {
  it("serviço não tem saldo", async () => {
    mock(Product.findOne).mockResolvedValue(produto(0, "servico"));

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 1
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("servico_nao_tem_saldo");
    expect(Product.update).not.toHaveBeenCalled();
  });

  it("produto de outra empresa não é encontrado", async () => {
    mock(Product.findOne).mockResolvedValue(null);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 1
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("produto_nao_encontrado");
    // A empresa entra no findOne: sem isso, uma loja mexeria no estoque da outra.
    expect(mock(Product.findOne).mock.calls[0][0].where).toEqual({
      id: PRODUTO,
      companyId: COMPANY
    });
  });

  it("tipo inválido é erro, não silêncio", async () => {
    const erro = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "sumiu" as any,
      quantity: 1
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
  });

  it("quantidade negativa é erro — o sinal vem do tipo", async () => {
    const erro = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: -3
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
  });

  /*
   * O ajuste informa o saldo QUE PASSA A VALER, e uma origem que controla
   * estoque diz -2 com toda a razão (peça vendida sem entrada). Recusar
   * transformava isso em zero e ainda relatava falha — 155 itens da Tupã em
   * 2026-08-19.
   */
  it("ajuste para saldo negativo passa quando quem chama permite", async () => {
    mock(Product.findOne).mockResolvedValue(produto(0));
    updateOk(-2);

    const r = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "ajuste",
      quantity: -2,
      permitirNegativo: true
    });

    expect(r.ok).toBe(true);
    expect(r.saldoDepois).toBe(-2);
    // O razão guarda o módulo da diferença aplicada; a direção está no tipo.
    expect(mock(StockMovement.create).mock.calls[0][0].quantity).toBe(2);
    expect(mock(StockMovement.create).mock.calls[0][0].balanceAfter).toBe(-2);
  });

  it("ajuste negativo continua recusado para quem NÃO permite", async () => {
    // É o movimento feito à mão: quem digita o número afirma que contou.
    const erro = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "ajuste",
      quantity: -2
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_STOCK_QUANTITY_MUST_BE_POSITIVE");
    expect(Product.update).not.toHaveBeenCalled();
  });

  it("permitirNegativo não libera entrada nem saída negativa", async () => {
    const erro = await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "saida",
      quantity: -1,
      permitirNegativo: true
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
  });
});

describe("o UPDATE é sempre condicional e escopado", () => {
  it("mexe só na linha daquele produto E daquela empresa", async () => {
    mock(Product.findOne).mockResolvedValue(produto(10));
    updateOk(11);

    await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 1
    });

    const where = mock(Product.update).mock.calls[0][1].where;
    expect(where.id).toBe(PRODUTO);
    expect(where.companyId).toBe(COMPANY);
  });

  it("usa returning, não reload — o balanceAfter é o desta operação", async () => {
    // Um reload leria o saldo já mexido por outra transação, e o extrato
    // mostraria uma conta que não fecha.
    mock(Product.findOne).mockResolvedValue(produto(10));
    updateOk(11);

    await MoveStockService({
      companyId: COMPANY,
      productId: PRODUTO,
      type: "entrada",
      quantity: 1
    });

    expect(mock(Product.update).mock.calls[0][1].returning).toBe(true);
  });
});
