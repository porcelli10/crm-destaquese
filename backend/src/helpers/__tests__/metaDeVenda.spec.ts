import { alvo, limitesDoMes, mesAtual, mesValido } from "../metaDeVenda";

describe("metaDeVenda", () => {
  it("o mês é o do BRASIL: 02:30 UTC do dia 1º ainda é o mês anterior", () => {
    expect(mesAtual(new Date("2026-10-01T02:30:00Z"))).toBe("2026-09");
    expect(mesAtual(new Date("2026-10-01T03:30:00Z"))).toBe("2026-10");
  });

  it("dezembro vira janeiro do ano seguinte, com o fuso cravado", () => {
    expect(limitesDoMes("2026-12")).toEqual({
      inicio: "2026-12-01T00:00:00-03:00",
      fim: "2027-01-01T00:00:00-03:00"
    });
  });

  it("recusa mês mal escrito", () => {
    expect(mesValido("2026-9")).toBe(false);
    expect(mesValido("2026-13")).toBe(false);
    expect(mesValido("2026-09")).toBe(true);
    expect(() => limitesDoMes("09/2026")).toThrow();
  });

  it("alvo: vazio é nulo, lixo é undefined, quantidade exige inteiro", () => {
    expect(alvo("", false)).toBeNull();
    expect(alvo(null, true)).toBeNull();
    expect(alvo("1500,5", false)).toBe(1500.5);
    expect(alvo("abc", false)).toBeUndefined();
    expect(alvo(-1, false)).toBeUndefined();
    expect(alvo(2.5, true)).toBeUndefined();
    expect(alvo("10", true)).toBe(10);
  });
});
