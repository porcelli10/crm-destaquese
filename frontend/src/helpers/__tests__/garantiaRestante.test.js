import { garantiaRestante, textoDaGarantia } from "../serviceOrders";

// 03/11/2026 15:00 no Brasil
const AGORA = new Date("2026-11-03T18:00:00Z").getTime();

describe("garantia restante da O.S.", () => {
  it("sem garantia não diz nada", () => {
    expect(garantiaRestante("2026-11-01T15:00:00Z", 0, AGORA)).toBeNull();
  });

  it("ainda não concluída: começa a contar na conclusão", () => {
    expect(textoDaGarantia(garantiaRestante(null, 90, AGORA))).toBe(
      "Garantia de 90 dias: começa a contar na conclusão"
    );
  });

  it("concluída em 01/11 com 90 dias: faltam 88, até 30/01", () => {
    const g = garantiaRestante("2026-11-01T15:00:00Z", 90, AGORA);
    expect(g.dias).toBe(88);
    expect(textoDaGarantia(g)).toBe("Garantia: faltam 88 dias (até 30/01/2027)");
  });

  it("vencida", () => {
    const g = garantiaRestante("2026-07-01T15:00:00Z", 90, AGORA);
    expect(g.dias).toBeLessThan(0);
    expect(textoDaGarantia(g)).toMatch(/^Garantia vencida há \d+ dias/);
  });

  it("conclusão às 23h no Brasil conta como aquele dia, não o seguinte", () => {
    // 02/11 23:30 Brasil = 03/11 02:30 UTC
    expect(garantiaRestante("2026-11-03T02:30:00Z", 30, AGORA).dias).toBe(29);
  });
});
