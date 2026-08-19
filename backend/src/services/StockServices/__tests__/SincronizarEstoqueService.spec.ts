jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../MoveStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../ProductServices", () => ({
  __esModule: true,
  createProduct: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import Product from "../../../models/Product";
import MoveStockService from "../MoveStockService";
import { createProduct } from "../ProductServices";
import SincronizarEstoqueService from "../SincronizarEstoqueService";
import { ProdutoExterno } from "../produtoExterno";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 18;

const externo = (parcial: Partial<ProdutoExterno>): ProdutoExterno => ({
  codigo: "",
  nome: "",
  quantidade: null,
  precoVenda: null,
  precoCusto: null,
  categoria: null,
  marca: null,
  unidade: null,
  codigoBarras: null,
  estoqueMinimo: null,
  ativo: null,
  ...parcial
});

/** Produto já no catálogo, com o `update` espionável. */
const existente = (parcial: any) => ({
  id: 1,
  sku: "A1",
  name: "TELA A11",
  stock: 10,
  salePrice: 100,
  costPrice: 50,
  type: "peca",
  update: jest.fn(),
  ...parcial
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Product.findAll).mockResolvedValue([]);
  mock(MoveStockService).mockResolvedValue({ ok: true, movement: { id: 1 } });
  mock(createProduct).mockImplementation(async (dados: any) => ({
    id: 99,
    ...dados,
    stock: 0,
    type: "peca"
  }));
});

describe("SincronizarEstoqueService", () => {
  it("cria o que não existe e ajusta o saldo do que criou", async () => {
    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 5 })]
    });

    expect(resumo.criados).toBe(1);
    expect(mock(createProduct)).toHaveBeenCalledWith(
      expect.objectContaining({ sku: "A1", name: "TELA A11" }),
      COMPANY
    );
    expect(resumo.saldoAjustado).toBe(1);
  });

  it("o saldo entra como AJUSTE — nunca como entrada", async () => {
    /*
     * Entrada SOMA ao que já existe: cada rodada dobraria o saldo. Ajuste é
     * contagem física, que é exatamente o que a origem externa afirma.
     */
    mock(Product.findAll).mockResolvedValue([existente({ stock: 10 })]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 3 })]
    });

    expect(mock(MoveStockService)).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ajuste", quantity: 3, productId: 1 })
    );
  });

  /*
   * A origem controla estoque negativo: 155 dos 5.059 itens da Tupã vieram
   * com `qtde_disponivel` abaixo de zero em 2026-08-19 — peça vendida sem
   * entrada registrada no sistema da loja.
   *
   * Sem `permitirNegativo`, cada um virava ERR_STOCK_QUANTITY_MUST_BE_POSITIVE
   * no relatório e ficava com saldo ZERO aqui: um número que a loja não tem.
   */
  it("saldo negativo da origem é espelhado, não recusado", async () => {
    mock(Product.findAll).mockResolvedValue([existente({ stock: 0 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: -2 })]
    });

    expect(mock(MoveStockService)).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ajuste",
        quantity: -2,
        permitirNegativo: true
      })
    );
    expect(resumo.falhas).toHaveLength(0);
  });

  it("não conta como ajustado quando o saldo já batia", async () => {
    // Ajuste sem diferença não vira linha no razão: o serviço devolve `ok`
    // sem `movement`. A segunda rodada de uma sincronização correta mostra
    // zero — que é a resposta certa, e não "não fez nada".
    mock(Product.findAll).mockResolvedValue([existente({ stock: 7 })]);
    mock(MoveStockService).mockResolvedValue({ ok: true, saldoDepois: 7 });

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 7 })]
    });

    expect(resumo.saldoAjustado).toBe(0);
    expect(resumo.falhas).toHaveLength(0);
  });

  it("quantidade nula NÃO toca no saldo", async () => {
    /*
     * O caso que protege contra o pior erro possível: o campo de quantidade
     * ter outro nome na API. Sem isto, `null` viraria zero e a sincronização
     * zeraria o estoque inteiro da loja sem dar erro em lugar nenhum.
     */
    mock(Product.findAll).mockResolvedValue([existente({ stock: 10 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: null })]
    });

    expect(mock(MoveStockService)).not.toHaveBeenCalled();
    expect(resumo.semQuantidade).toBe(1);
  });

  it("pula item sem código em vez de criar produto repetido", async () => {
    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "", nome: "SEM CÓDIGO", quantidade: 1 })]
    });

    expect(resumo.semCodigo).toBe(1);
    expect(mock(createProduct)).not.toHaveBeenCalled();
  });

  it("NUNCA sobrescreve o nome do produto que já existe", async () => {
    const produto = existente({ name: "TELA A11 (BOA)" });
    mock(Product.findAll).mockResolvedValue([produto]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [
        externo({ codigo: "A1", nome: "FLEX P OWER E40", precoVenda: 120 })
      ]
    });

    expect(produto.update).toHaveBeenCalledWith({ salePrice: 120 });
    expect(produto.update.mock.calls[0][0]).not.toHaveProperty("name");
  });

  it("com atualizarPrecos desligado, o preço daqui fica de pé", async () => {
    const produto = existente({ salePrice: 100 });
    mock(Product.findAll).mockResolvedValue([produto]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      atualizarPrecos: false,
      itens: [externo({ codigo: "A1", nome: "X", precoVenda: 999 })]
    });

    expect(produto.update).not.toHaveBeenCalled();
  });

  it("preço igual não gera update — 100 e 100.00 são o mesmo preço", async () => {
    const produto = existente({ salePrice: "100.00" });
    mock(Product.findAll).mockResolvedValue([produto]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "X", precoVenda: 100 })]
    });

    expect(produto.update).not.toHaveBeenCalled();
    expect(resumo.atualizados).toBe(0);
  });

  it("conta o que existe aqui e não veio, sem desativar nada", async () => {
    /*
     * Desativar em massa é o estrago que uma paginação incompleta causaria:
     * o agente de IA passaria a responder "não temos" para a loja inteira.
     */
    const sumido = existente({ id: 2, sku: "B2" });
    mock(Product.findAll).mockResolvedValue([existente({}), sumido]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "X", quantidade: 1 })]
    });

    expect(resumo.naoVieram).toBe(1);
    expect(sumido.update).not.toHaveBeenCalled();
  });

  it("serviço não recebe movimento de saldo", async () => {
    const servico = existente({ type: "servico" });
    mock(Product.findAll).mockResolvedValue([servico]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "MÃO DE OBRA", quantidade: 5 })]
    });

    expect(mock(MoveStockService)).not.toHaveBeenCalled();
    expect(resumo.falhas).toHaveLength(0);
  });

  it("simular conta e não grava", async () => {
    mock(Product.findAll).mockResolvedValue([existente({ stock: 2 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      simular: true,
      itens: [
        externo({ codigo: "A1", nome: "X", quantidade: 9 }),
        externo({ codigo: "NOVO", nome: "Y", quantidade: 1 })
      ]
    });

    expect(resumo.criados).toBe(1);
    expect(resumo.saldoAjustado).toBe(2);
    expect(mock(createProduct)).not.toHaveBeenCalled();
    expect(mock(MoveStockService)).not.toHaveBeenCalled();
  });

  it("falha de um item não derruba os outros", async () => {
    mock(createProduct)
      .mockRejectedValueOnce(new Error("ERR_PRODUCT_SKU_ALREADY_EXISTS"))
      .mockResolvedValueOnce({ id: 5, type: "peca", stock: 0 });

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [
        externo({ codigo: "A1", nome: "X", quantidade: 1 }),
        externo({ codigo: "A2", nome: "Y", quantidade: 1 })
      ]
    });

    expect(resumo.falhas).toEqual([
      { codigo: "A1", erro: "ERR_PRODUCT_SKU_ALREADY_EXISTS" }
    ]);
    expect(resumo.criados).toBe(1);
  });
});
