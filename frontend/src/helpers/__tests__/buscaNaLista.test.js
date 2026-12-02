import { casaComBusca } from "../buscaNaLista";

describe("casaComBusca", () => {
  it("busca vazia deixa tudo passar", () => {
    expect(casaComBusca("", ["qualquer"])).toBe(true);
    expect(casaComBusca("   ", [])).toBe(true);
  });

  it("palavras em qualquer ordem, em textos diferentes", () => {
    const textos = ["envio_orcamento", "Seu reparo ficou pronto"];
    expect(casaComBusca("reparo orcamento", textos)).toBe(true);
    expect(casaComBusca("pronto envio", textos)).toBe(true);
  });

  it("ignora acento e maiúscula nos dois sentidos", () => {
    expect(casaComBusca("ORÇAMENTO", ["orcamento enviado"])).toBe(true);
    expect(casaComBusca("orcamento", ["Orçamento enviado"])).toBe(true);
  });

  it("todas as palavras precisam aparecer", () => {
    expect(casaComBusca("reparo garantia", ["reparo pronto"])).toBe(false);
  });

  it("tolera texto nulo", () => {
    expect(casaComBusca("oi", [null, undefined, "oi tudo bem"])).toBe(true);
  });
});
