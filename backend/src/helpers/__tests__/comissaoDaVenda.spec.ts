import {
  percentualAceitavel,
  percentualAplicavel,
  percentualValido,
  valorDaComissao
} from "../comissaoDaVenda";

describe("percentualValido", () => {
  it("aceita número, string e vírgula, com duas casas", () => {
    expect(percentualValido(5)).toBe(5);
    expect(percentualValido("2,5")).toBe(2.5);
    expect(percentualValido(" 10.456 ")).toBe(10.46);
  });

  it("vazio e nulo são null — não configurado, não zero", () => {
    expect(percentualValido("")).toBeNull();
    expect(percentualValido(null)).toBeNull();
    expect(percentualValido(undefined)).toBeNull();
  });

  it("zero É um percentual", () => {
    expect(percentualValido(0)).toBe(0);
    expect(percentualValido("0")).toBe(0);
  });

  it("fora de 0–100 e lixo viram null", () => {
    expect(percentualValido(-1)).toBeNull();
    expect(percentualValido(101)).toBeNull();
    expect(percentualValido("abc")).toBeNull();
  });
});

describe("percentualAceitavel", () => {
  it("vazio é aceitável (limpa), 150 não", () => {
    expect(percentualAceitavel("")).toBe(true);
    expect(percentualAceitavel(undefined)).toBe(true);
    expect(percentualAceitavel(150)).toBe(false);
    expect(percentualAceitavel("x")).toBe(false);
  });
});

describe("percentualAplicavel", () => {
  it("o do atendente vence o da empresa", () => {
    expect(percentualAplicavel({ doAtendente: 7, daEmpresa: "3" })).toBe(7);
  });

  it("zero do atendente vence — ele não ganha comissão, e isso é uma escolha", () => {
    expect(percentualAplicavel({ doAtendente: 0, daEmpresa: "3" })).toBe(0);
  });

  it("sem o do atendente vale o da empresa; sem os dois, null", () => {
    expect(percentualAplicavel({ doAtendente: null, daEmpresa: "3" })).toBe(3);
    expect(percentualAplicavel({ doAtendente: null, daEmpresa: "" })).toBeNull();
  });
});

describe("valorDaComissao", () => {
  it("o caso do print: 3.500 a 10% dá 350", () => {
    expect(valorDaComissao(3500, 10)).toBe(350);
  });

  it("centavos exatos", () => {
    expect(valorDaComissao("665.70", 2.5)).toBe(16.64);
  });

  it("sem % não há comissão; com % e valor zero há R$ 0", () => {
    expect(valorDaComissao(1000, null)).toBeNull();
    expect(valorDaComissao(0, 10)).toBe(0);
  });
});
