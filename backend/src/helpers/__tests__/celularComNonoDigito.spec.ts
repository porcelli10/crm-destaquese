import { celularComNonoDigito } from "../numeroBrasileiro";

describe("celularComNonoDigito", () => {
  it("acrescenta o 9 no celular de 12 dígitos (os rejeitados reais)", () => {
    expect(celularComNonoDigito("559293171028")).toBe("5592993171028");
    expect(celularComNonoDigito("556796829440")).toBe("5567996829440");
    expect(celularComNonoDigito("559182084040")).toBe("5591982084040");
  });
  it("não mexe no que já tem o 9", () => {
    expect(celularComNonoDigito("5511915656962")).toBe("5511915656962");
  });
  it("não mexe em fixo (2-5 depois do DDD)", () => {
    expect(celularComNonoDigito("551133334444")).toBe("551133334444");
    expect(celularComNonoDigito("559232334444")).toBe("559232334444");
  });
  it("não mexe em número estrangeiro nem sem DDI", () => {
    expect(celularComNonoDigito("14155552671")).toBe("14155552671");
    expect(celularComNonoDigito("9293171028")).toBe("9293171028");
  });
});
