import { valorEmReais } from "../valorEmReais";

describe("valorEmReais", () => {
  it("entende o formato brasileiro com milhar e centavos", () => {
    expect(valorEmReais("1.500,00")).toBe(1500);
    expect(valorEmReais("12.345.678,90")).toBe(12345678.9);
    expect(valorEmReais("R$ 1.500,50")).toBe(1500.5);
  });

  it("entende vírgula decimal sem milhar", () => {
    expect(valorEmReais("1500,5")).toBe(1500.5);
    expect(valorEmReais("0,99")).toBe(0.99);
  });

  it("trata ponto seguido de três dígitos como milhar", () => {
    expect(valorEmReais("1.500")).toBe(1500);
    expect(valorEmReais("1.500.000")).toBe(1500000);
  });

  it("mantém o ponto decimal que o input numérico entrega", () => {
    expect(valorEmReais("1500.5")).toBe(1500.5);
    expect(valorEmReais("1500.50")).toBe(1500.5);
    expect(valorEmReais(1500)).toBe(1500);
  });

  it("vazio, lixo e negativo viram zero", () => {
    expect(valorEmReais("")).toBe(0);
    expect(valorEmReais(null)).toBe(0);
    expect(valorEmReais("abc")).toBe(0);
    expect(valorEmReais("-10")).toBe(0);
  });
});
