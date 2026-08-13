jest.mock("../../../models/ServiceOrderItem", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/StockMovement", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Product", () => ({ __esModule: true, default: {} }));
jest.mock("../MoveStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import ConsumeServiceOrderStockService from "../ConsumeServiceOrderStockService";
import ServiceOrderItem from "../../../models/ServiceOrderItem";
import StockMovement from "../../../models/StockMovement";
import Setting from "../../../models/Setting";
import MoveStockService from "../MoveStockService";
import { logger } from "../../../utils/logger";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 3;
const OS: any = { id: 900, number: 42, companyId: COMPANY };

const item = (productId: number | null, quantity = 1, type = "peca") => ({
  productId,
  quantity,
  product: productId ? { id: productId, type } : null
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue(null); // sem config = padrão "aprovado"
  mock(StockMovement.findOne).mockResolvedValue(null); // ainda não baixou
  mock(ServiceOrderItem.findAll).mockResolvedValue([]);
  mock(MoveStockService).mockResolvedValue({ ok: true, saldoDepois: 5 });
});

describe("quando dá baixa", () => {
  it("no status padrão (aprovado), sem configuração nenhuma", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10, 2)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).toHaveBeenCalledTimes(1);
    const chamada = mock(MoveStockService).mock.calls[0][0];
    expect(chamada.type).toBe("saida");
    expect(chamada.productId).toBe(10);
    expect(chamada.quantity).toBe(2);
    expect(chamada.serviceOrderId).toBe(OS.id);
    // A O.S. no motivo é o que permite achar a peça depois no extrato.
    expect(chamada.reason).toContain("42");
  });

  it("no status configurado pela empresa", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "concluido" });
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(MoveStockService).toHaveBeenCalledTimes(1);
  });

  it("permite negativo — não trava o conserto por cadastro incompleto", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(mock(MoveStockService).mock.calls[0][0].permitirNegativo).toBe(true);
  });

  it("saldo negativo vira aviso no log — é o sinal de que faltou entrada", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);
    mock(MoveStockService).mockResolvedValue({ ok: true, saldoDepois: -2 });

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(logger.warn).toHaveBeenCalled();
    expect(mock(logger.warn).mock.calls[0][0]).toMatch(/NEGATIVO/);
  });
});

describe("quando NÃO dá baixa", () => {
  it("status diferente do configurado", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "orcamento"
    });

    expect(MoveStockService).not.toHaveBeenCalled();
  });

  it("recurso desligado com 'off'", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "off" });
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).not.toHaveBeenCalled();
  });

  it("O.S. QUE JÁ TEVE BAIXA — a trava contra baixar duas vezes", async () => {
    /*
     * Mover o card para "aprovado", voltar e aprovar de novo baixaria a peça
     * duas vezes. Estoque que some sozinho é o tipo de bug que ninguém liga
     * ao Kanban.
     */
    mock(StockMovement.findOne).mockResolvedValue({ id: 1 });
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).not.toHaveBeenCalled();
  });

  it("item de texto livre é ignorado", async () => {
    // Hoje, em produção, TODOS os itens são texto livre — é isso que deixa o
    // recurso nascer ligado sem quebrar nada.
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(null), item(null, 3)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).not.toHaveBeenCalled();
  });

  it("item de serviço é ignorado — mão de obra não sai da prateleira", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10, 1, "servico")]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).not.toHaveBeenCalled();
  });
});

describe("nunca derruba a mudança de status", () => {
  it("erro no meio da baixa é engolido e logado", async () => {
    mock(ServiceOrderItem.findAll).mockRejectedValue(new Error("banco caiu"));

    await expect(
      ConsumeServiceOrderStockService({
        serviceOrder: OS,
        companyId: COMPANY,
        status: "aprovado"
      })
    ).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalled();
  });

  it("uma peça que falha não impede as outras", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10), item(11)]);
    mock(MoveStockService)
      .mockResolvedValueOnce({ ok: false, motivo: "sem_saldo" })
      .mockResolvedValueOnce({ ok: true, saldoDepois: 1 });

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(MoveStockService).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalled();
  });
});

describe("isolamento entre empresas", () => {
  it("a trava de baixa repetida olha a empresa junto da O.S.", async () => {
    mock(ServiceOrderItem.findAll).mockResolvedValue([item(10)]);

    await ConsumeServiceOrderStockService({
      serviceOrder: OS,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(mock(StockMovement.findOne).mock.calls[0][0].where).toEqual({
      companyId: COMPANY,
      serviceOrderId: OS.id
    });
  });
});
