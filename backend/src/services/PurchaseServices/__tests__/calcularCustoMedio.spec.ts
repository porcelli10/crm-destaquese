jest.mock("../../../models/Purchase", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/PurchaseItem", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Product", () => ({ __esModule: true, default: {} }));
jest.mock("../../StockServices/MoveStockService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

import { calcularCustoMedio } from "../ReceivePurchaseService";

describe("custo médio ponderado", () => {
  it("primeira compra: o médio é o custo da compra", () => {
    expect(calcularCustoMedio(0, 0, 10, 90)).toBe(90);
  });

  it("segunda compra mais cara puxa o médio para cima, proporcionalmente", () => {
    // 10 peças a 90 + 10 a 130 = 2200 / 20 = 110
    expect(calcularCustoMedio(10, 90, 10, 130)).toBe(110);
  });

  it("lote pequeno mexe pouco no médio", () => {
    // 100 a 10 + 1 a 110 = 1110 / 101 = 10.99
    expect(calcularCustoMedio(100, 10, 1, 110)).toBe(10.99);
  });

  it("o denominador é o saldo ANTES — usar o depois puxaria para a última compra", () => {
    /*
     * Com saldo 10 (médio 90) entrando 10 a 130, o certo é 110. Se alguém
     * trocasse o denominador pelo saldo já somado (20 + 10 = 30), daria 73,33
     * — número que não é nem o antigo nem o novo.
     */
    const certo = calcularCustoMedio(10, 90, 10, 130);
    expect(certo).toBe(110);
    expect(certo).not.toBeCloseTo((10 * 90 + 10 * 130) / 30, 2);
  });

  it("saldo negativo: o custo da compra vira o médio", () => {
    // Peça que saiu sem ter entrado. A média explodiria ou inverteria de
    // sinal; o custo da compra é a única informação confiável ali.
    expect(calcularCustoMedio(-5, 90, 10, 130)).toBe(130);
  });

  it("quantidade zero não muda o médio", () => {
    expect(calcularCustoMedio(10, 90, 0, 999)).toBe(90);
  });

  it("arredonda para centavos", () => {
    // 3 a 10 + 1 a 12 = 42 / 4 = 10.5 — e nada de 10.499999
    expect(calcularCustoMedio(3, 10, 1, 12)).toBe(10.5);
    expect(calcularCustoMedio(3, 10, 1, 11)).toBe(10.25);
  });

  it("valores em string (DECIMAL do Postgres) não viram concatenação", () => {
    // "10" + "5" seria "105" se alguém somasse sem normalizar.
    expect(calcularCustoMedio("10" as any, "90" as any, "10" as any, "130" as any)).toBe(110);
  });
});
