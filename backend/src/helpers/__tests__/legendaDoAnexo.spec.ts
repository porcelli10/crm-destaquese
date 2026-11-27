import { legendaDoAnexo } from "../legendaDoAnexo";

describe("legendaDoAnexo", () => {
  it("põe a legenda só no primeiro anexo", () => {
    const body = "Notebook ASUS Vivobook — Cartão: R$ 2.450,00\n\nR$ 2.200,00 (Valor PIX)";
    expect([0, 1, 2].map(i => legendaDoAnexo(i, body))).toEqual([body, "", ""]);
  });

  it("sem legenda, nenhum anexo ganha texto", () => {
    expect(legendaDoAnexo(0, undefined)).toBe("");
    expect(legendaDoAnexo(0, "")).toBe("");
    expect(legendaDoAnexo(1, undefined)).toBe("");
  });
});
