jest.mock("../../StockServices/MoveStockService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import { serializar } from "../UsedDeviceService";
import { termoDeCompra, termoDeVenda, dataPorExtenso, dinheiroBr } from "../TermosDoAparelhoPdf";

const aparelho: any = {
  id: 7,
  number: 3,
  status: "vendido",
  brand: "Apple",
  model: "iPhone 11",
  capacity: "128 GB",
  color: "Preto",
  imei1: "490154203237518",
  imei2: null,
  batteryHealth: 86,
  accessories: '["caixa","carregador"]',
  accessoriesOther: null,
  conditions: '{"marcasDeUso":"sim","tela":"trocada","cameras":"ok","biometria":"ok"}',
  technicalNote: "Tela trocada antes",
  purchasePrice: "300.00",
  purchasedAt: new Date("2026-11-10T15:00:00Z"),
  sellerName: "João Vendedor",
  sellerDocument: "123.456.789-09",
  sellerPhone: "(21) 99999-0000",
  askingPrice: "1100.00",
  salePrice: "1000.00",
  soldAt: new Date("2026-11-16T15:00:00Z"),
  buyerName: "Maria Compradora",
  buyerDocument: "987.654.321-00",
  salePaymentMethod: "Cartão de crédito",
  saleAccessories: '["caixa"]',
  warrantyDays: 90,
  costs: [
    { id: 1, kind: "estoque", productId: 5, product: { name: "Bateria iPhone 11" }, description: "Bateria iPhone 11", quantity: 1, unitCost: "120.00", totalCost: "120.00", financialEntryId: null },
    { id: 2, kind: "avulso", productId: null, description: "Troca de tela", quantity: 1, unitCost: "80.00", totalCost: "80.00", financialEntryId: 9 }
  ]
};

const loja = { nome: "Oficial TI", cidade: "Rio de Janeiro - RJ", logoPath: null, cor: null };

describe("aparelho usado: sigilo de custo e termos", () => {
  it("admin vê custo total e lucro", () => {
    const r: any = serializar(aparelho, true);
    expect(r.totalCost).toBe(500);
    expect(r.resultado).toEqual({ receita: 1000, custo: 500, lucro: 500, margem: 50 });
    expect(r.costs[0].totalCost).toBe(120);
  });

  it("quem não é admin (e o termo de venda) não recebe custo nenhum", () => {
    const r: any = serializar(aparelho, false);
    const json = JSON.stringify(r);
    expect(r.purchasePrice).toBeUndefined();
    expect(r.totalCost).toBeUndefined();
    expect(r.resultado).toBeUndefined();
    expect(r.costs.every((c: any) => c.unitCost === undefined && c.totalCost === undefined)).toBe(true);
    expect(json).not.toContain("300");
    expect(json).not.toContain("120");
    expect(r.salePrice).toBe(1000);
  });

  it("gera os dois termos como PDF", async () => {
    const compra = await termoDeCompra(aparelho, loja);
    const venda = await termoDeVenda(serializar(aparelho, false), loja);
    expect(compra.slice(0, 4).toString()).toBe("%PDF");
    expect(venda.slice(0, 4).toString()).toBe("%PDF");
    expect(compra.length).toBeGreaterThan(2000);
    expect(venda.length).toBeGreaterThan(2000);
  });

  it("formata data por extenso no dia do Brasil e dinheiro", () => {
    // 02:30 UTC do dia 17 ainda é dia 16 no Brasil
    expect(dataPorExtenso("2026-11-17T02:30:00Z")).toBe("16 de novembro de 2026");
    expect(dinheiroBr(1000)).toBe("R$ 1.000,00");
  });
});

describe("aparelho novo (2026-12-03)", () => {
  const novo: any = {
    ...aparelho,
    condition: "novo",
    imei1: null,
    batteryHealth: null,
    conditions: null,
    sellerName: null,
    sellerDocument: null,
    sellerPhone: null,
    warrantyPlanDays: 365,
    warrantyNote: "1 ano de garantia Apple",
    warrantyDays: 365,
    costs: []
  };

  it("sai serializado como novo, com a garantia do cadastro", () => {
    const r: any = serializar(novo, false);
    expect(r.condition).toBe("novo");
    expect(r.warrantyPlanDays).toBe(365);
    expect(r.warrantyNote).toBe("1 ano de garantia Apple");
  });

  it("usado continua sendo o padrão quando a condição não veio", () => {
    expect((serializar({ ...aparelho, condition: undefined }, false) as any).condition).toBe("usado");
  });

  it("gera o termo de venda sem IMEI e sem bateria", async () => {
    const pdf = await termoDeVenda(serializar(novo, false), loja);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
  });
});
