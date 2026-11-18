import {
  custoTotal,
  dinheiro,
  formaDePagamento,
  imeiValido,
  lerCondicoes,
  tipoDeAparelho,
  usaImei,
  rotuloDoIdentificador,
  ciclosDaBateria,
  listaDeChaves,
  normalizarImei,
  resultadoDaVenda,
  rotuloDoAparelho,
  saudeDaBateria,
  ACESSORIOS_DA_COMPRA
} from "../aparelhoUsado";

describe("aparelhoUsado", () => {
  it("confere o dígito verificador do IMEI (Luhn)", () => {
    expect(imeiValido("490154203237518")).toBe(true);
    expect(imeiValido("49-015420-323751-8")).toBe(true);
    expect(imeiValido("490154203237519")).toBe(false);
    expect(imeiValido("12345")).toBe(false);
  });

  it("normaliza IMEI para dígitos e deixa número de série como texto", () => {
    expect(normalizarImei(" 49 015420 323751 8 ")).toBe("490154203237518");
    expect(normalizarImei("f2lx123abc")).toBe("F2LX123ABC");
    expect(normalizarImei("")).toBeNull();
  });

  it("lê dinheiro digitado em pt-BR e recusa negativo", () => {
    expect(dinheiro("1.000,50")).toBe(1000.5);
    expect(dinheiro("R$ 300")).toBe(300);
    expect(dinheiro("300.75")).toBe(300.75);
    expect(dinheiro("1.500")).toBe(1500);
    expect(dinheiro(-5)).toBe(0);
    expect(dinheiro("abc")).toBe(0);
  });

  it("custo total = valor pago + peças e serviços aplicados", () => {
    expect(custoTotal(300, [{ totalCost: 120 }, { totalCost: "80.5" }])).toBe(500.5);
    expect(custoTotal("300", [])).toBe(300);
  });

  it("lucro e margem da venda sobre o custo total", () => {
    const r = resultadoDaVenda(1000, 300, [{ totalCost: 200 }]);
    expect(r).toEqual({ receita: 1000, custo: 500, lucro: 500, margem: 50 });
    expect(resultadoDaVenda(0, 300).margem).toBeNull();
    expect(resultadoDaVenda(250, 300).lucro).toBe(-50);
  });

  it("aceita só chaves conhecidas de acessórios, sem repetir", () => {
    expect(
      listaDeChaves('["caixa","caixa","bomba","nota_fiscal"]', ACESSORIOS_DA_COMPRA)
    ).toEqual(["caixa", "nota_fiscal"]);
    expect(listaDeChaves("lixo", ACESSORIOS_DA_COMPRA)).toEqual([]);
  });

  it("condições fora da lista viram nulo", () => {
    expect(lerCondicoes({ tela: "trocada", cameras: "quebrada" })).toEqual({
      marcasDeUso: null,
      tela: "trocada",
      cameras: null,
      biometria: null,
      teclado: null,
      trackpad: null,
      portas: null
    });
  });

  it("notebook: condições próprias, número de série e ciclos", () => {
    expect(lerCondicoes({ teclado: "defeito", trackpad: "ok" })).toMatchObject({
      teclado: "defeito",
      trackpad: "ok",
      portas: null
    });
    expect(tipoDeAparelho("NOTEBOOK")).toBe("notebook");
    expect(tipoDeAparelho("geladeira")).toBe("celular");
    expect(usaImei("notebook")).toBe(false);
    expect(usaImei("tablet")).toBe(true);
    expect(rotuloDoIdentificador("notebook")).toBe("Número de série");
    expect(ciclosDaBateria("312")).toBe(312);
    expect(ciclosDaBateria("-1")).toBeNull();
    expect(ciclosDaBateria("")).toBeNull();
  });

  it("saúde da bateria entre 0 e 100", () => {
    expect(saudeDaBateria("87")).toBe(87);
    expect(saudeDaBateria("120")).toBeNull();
    expect(saudeDaBateria("")).toBeNull();
  });

  it("forma de pagamento só da lista do Caixa", () => {
    expect(formaDePagamento("pix")).toBe("PIX");
    expect(formaDePagamento("cartão de crédito")).toBe("Cartão de crédito");
    expect(formaDePagamento("fiado")).toBeNull();
  });

  it("monta o rótulo curto do aparelho", () => {
    expect(
      rotuloDoAparelho({ brand: "Apple", model: "iPhone 11", capacity: "128 GB", color: "Preto" })
    ).toBe("Apple iPhone 11 · 128 GB · Preto");
    expect(rotuloDoAparelho({})).toBe("Aparelho");
  });
});
