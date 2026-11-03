import { dataDoPagamento, vendasDoCard, LinhaDeHistorico } from "../vendasDoCardNoCaixa";

const linha = (extra: Partial<LinhaDeHistorico>): LinhaDeHistorico => ({
  id: 1,
  value: 0,
  previousValue: 0,
  valueDate: new Date("2026-11-03T15:00:00Z"),
  isAdditionalSale: false,
  serviceOrderId: null,
  createdAt: new Date("2026-11-03T21:00:00Z"),
  ...extra
});

describe("vendasDoCard", () => {
  it("card com uma venda: uma receita com o total", () => {
    const v = vendasDoCard({ value: 290, valueAt: new Date("2026-10-31T15:00:00Z") }, [
      linha({ id: 1, value: 290 })
    ]);
    expect(v).toEqual([{ saleHistoryId: null, valor: 290, data: new Date("2026-10-31T15:00:00Z") }]);
  });

  it("cliente voltou: a primeira (total menos as novas) e a nova, cada uma com a data dela", () => {
    const v = vendasDoCard({ value: 478, valueAt: new Date("2026-10-31T15:00:00Z") }, [
      linha({ id: 1, value: 290 }),
      linha({ id: 2, value: 478, previousValue: 290, isAdditionalSale: true, valueDate: new Date("2026-11-02T15:00:00Z") })
    ]);
    expect(v).toEqual([
      { saleHistoryId: null, valor: 290, data: new Date("2026-10-31T15:00:00Z") },
      { saleHistoryId: 2, valor: 188, data: new Date("2026-11-02T15:00:00Z") }
    ]);
  });

  it("venda que veio de O.S. fica fora (a O.S. já lança a receita dela)", () => {
    const soOs = vendasDoCard({ value: 450, valueAt: new Date() }, [
      linha({ id: 1, value: 450, serviceOrderId: 55 })
    ]);
    expect(soOs).toEqual([]);

    const novaDaOs = vendasDoCard({ value: 740, valueAt: new Date("2026-10-31T15:00:00Z") }, [
      linha({ id: 1, value: 290 }),
      linha({ id: 2, value: 740, previousValue: 290, isAdditionalSale: true, serviceOrderId: 55 })
    ]);
    expect(novaDaOs.map(x => x.saleHistoryId)).toEqual([null]);
    expect(novaDaOs[0].valor).toBe(290);
  });

  it("card sem valor não tem venda", () => {
    expect(vendasDoCard({ value: 0, valueAt: null }, [])).toEqual([]);
  });
});

describe("dataDoPagamento", () => {
  const base = { dataDaVenda: "2026-11-01", hoje: "2026-11-03" };

  it("nunca foi paga e está fora da coluna de fechamento: pendente", () => {
    expect(dataDoPagamento({ ...base, naColunaDeFechamento: false, pagoEmAtual: null, existe: true })).toBeNull();
  });

  it("já paga e o card SAIU da coluna de fechamento: continua paga, mesma data", () => {
    expect(dataDoPagamento({ ...base, naColunaDeFechamento: false, pagoEmAtual: "2026-11-02", existe: true })).toBe("2026-11-02");
  });

  it("nasce já na coluna: paga na data da venda", () => {
    expect(dataDoPagamento({ ...base, naColunaDeFechamento: true, pagoEmAtual: null, existe: false })).toBe("2026-11-01");
  });

  it("era pendente e o card chegou à coluna agora: paga HOJE", () => {
    expect(dataDoPagamento({ ...base, naColunaDeFechamento: true, pagoEmAtual: null, existe: true })).toBe("2026-11-03");
  });

  it("já estava paga: mantém o dia", () => {
    expect(dataDoPagamento({ ...base, naColunaDeFechamento: true, pagoEmAtual: "2026-11-02", existe: true })).toBe("2026-11-02");
  });
});
