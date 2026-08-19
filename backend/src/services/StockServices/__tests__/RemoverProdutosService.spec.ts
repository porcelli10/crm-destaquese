jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), destroy: jest.fn() }
}));
jest.mock("../../../models/PurchaseItem", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { Op } from "sequelize";

import RemoverProdutosService from "../RemoverProdutosService";
import Product from "../../../models/Product";
import PurchaseItem from "../../../models/PurchaseItem";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 18;

const produto = (id: number, name = `Produto ${id}`) => ({ id, name });

beforeEach(() => {
  jest.clearAllMocks();
  mock(Product.findAll).mockResolvedValue([]);
  mock(Product.destroy).mockResolvedValue(0);
  mock(PurchaseItem.findAll).mockResolvedValue([]);
});

/** O `where` com que o `destroy` foi chamado. */
const whereDoDestroy = (): any => mock(Product.destroy).mock.calls[0][0].where;

describe("apagar produto do catálogo", () => {
  it("apaga os que existem e devolve quantos foram", async () => {
    mock(Product.findAll).mockResolvedValue([produto(1), produto(2)]);
    mock(Product.destroy).mockResolvedValue(2);

    const resultado = await RemoverProdutosService({
      ids: [1, 2],
      companyId: EMPRESA
    });

    expect(resultado).toEqual({
      apagados: 2,
      bloqueados: [],
      naoEncontrados: 0
    });
    expect(whereDoDestroy().id[Op.in]).toEqual([1, 2]);
  });

  /*
   * O `companyId` é o que impede apagar o catálogo de outra empresa mandando
   * id na mão. Ele precisa estar na BUSCA e também no `destroy` — sem ele lá,
   * o segundo passo apagaria por id solto.
   */
  it("nunca sai do catálogo da empresa", async () => {
    mock(Product.findAll).mockResolvedValue([produto(1)]);
    mock(Product.destroy).mockResolvedValue(1);

    await RemoverProdutosService({ ids: [1], companyId: EMPRESA });

    expect(mock(Product.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
    expect(whereDoDestroy().companyId).toBe(EMPRESA);
  });

  it("id repetido não conta duas vezes", async () => {
    mock(Product.findAll).mockResolvedValue([produto(1)]);
    mock(Product.destroy).mockResolvedValue(1);

    const resultado = await RemoverProdutosService({
      ids: [1, 1, "1"],
      companyId: EMPRESA
    });

    expect(mock(Product.findAll).mock.calls[0][0].where.id[Op.in]).toEqual([1]);
    expect(resultado.naoEncontrados).toBe(0);
  });

  /*
   * Lista vazia é erro, e não "apaguei zero": um sucesso sem efeito esconde o
   * bug de quem chamou. Mesma régua da busca vazia do agente de IA.
   */
  it("lista vazia é erro, não sucesso silencioso", async () => {
    const erro = await RemoverProdutosService({
      ids: [],
      companyId: EMPRESA
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_NO_PRODUCT_SELECTED");
    expect(Product.destroy).not.toHaveBeenCalled();
  });

  it("lista que não é lista também é erro", async () => {
    const erro = await RemoverProdutosService({
      ids: "7" as any,
      companyId: EMPRESA
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
  });

  it("id que já não existe é contado, não é erro", async () => {
    mock(Product.findAll).mockResolvedValue([produto(1)]);
    mock(Product.destroy).mockResolvedValue(1);

    const resultado = await RemoverProdutosService({
      ids: [1, 999],
      companyId: EMPRESA
    });

    expect(resultado.apagados).toBe(1);
    expect(resultado.naoEncontrados).toBe(1);
  });

  it("nenhum encontrado não chama o destroy", async () => {
    const resultado = await RemoverProdutosService({
      ids: [999],
      companyId: EMPRESA
    });

    expect(Product.destroy).not.toHaveBeenCalled();
    expect(resultado).toEqual({
      apagados: 0,
      bloqueados: [],
      naoEncontrados: 1
    });
  });
});

/*
 * `PurchaseItems.productId` é CASCADE e obrigatório: apagar o produto apagaria
 * a linha da compra, e o total dela deixaria de bater com a soma dos itens —
 * em silêncio.
 */
describe("produto citado numa compra", () => {
  it("não é apagado, e volta com o motivo", async () => {
    mock(Product.findAll).mockResolvedValue([produto(1, "Tela A11")]);
    mock(PurchaseItem.findAll).mockResolvedValue([{ productId: 1 }]);

    const resultado = await RemoverProdutosService({
      ids: [1],
      companyId: EMPRESA
    });

    expect(Product.destroy).not.toHaveBeenCalled();
    expect(resultado.apagados).toBe(0);
    expect(resultado.bloqueados).toEqual([
      { id: 1, name: "Tela A11", motivo: "em_compra" }
    ]);
  });

  it("não impede o resto da seleção de ser apagado", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto(1, "Tela A11"),
      produto(2, "Cola"),
      produto(3, "Bateria")
    ]);
    mock(PurchaseItem.findAll).mockResolvedValue([{ productId: 2 }]);
    mock(Product.destroy).mockResolvedValue(2);

    const resultado = await RemoverProdutosService({
      ids: [1, 2, 3],
      companyId: EMPRESA
    });

    expect(whereDoDestroy().id[Op.in]).toEqual([1, 3]);
    expect(resultado.apagados).toBe(2);
    expect(resultado.bloqueados.map(b => b.id)).toEqual([2]);
  });
});
