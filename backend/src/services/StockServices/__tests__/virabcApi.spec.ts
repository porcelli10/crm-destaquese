import {
  indexarPrazos,
  motivoDoErroVirabc,
  paraProdutoExternoVirabc,
  prazoDoItem,
  textoDoPrazo
} from "../virabcApi";

// Linhas REAIS das duas tabelas (2026-11-11).
const PRAZOS = [
  { id: "planilha-5", equipment: "Computadores PC", model: "Conforme o equipamento", service: "MEMÓRIA", amount: 40, unit: "minutes" },
  { id: "p-a", equipment: "Celular ou tablet Android", model: "Conforme o equipamento", service: "TROCA DE TELA MOTOROLA", amount: 1, unit: "hours" },
  { id: "p-b", equipment: "iPhone ou iPad", model: "Conforme o equipamento", service: "TROCA DE TELA", amount: 1, unit: "hours" },
  { id: "p-c", equipment: "iPhone ou iPad", model: "Conforme o equipamento", service: "REPARO DE PLACA", amount: 3, unit: "days" },
  { id: "p-d", equipment: "iPhone ou iPad", model: "Conforme o equipamento", service: "TAMPA TRASEIRA IPHONE 11/12/13/14", amount: 4, unit: "hours" },
  { id: "p-e", equipment: "Computadores PC", model: "Conforme o equipamento", service: "REPARO DE PLACA NOTE COMUM (À PARTIR DE)", amount: 15, unit: "days" }
];
const indice = indexarPrazos(PRAZOS);

describe("textoDoPrazo", () => {
  it("monta o texto com singular e plural", () => {
    expect(textoDoPrazo({ amount: 1, unit: "hours" })).toBe("1 hora");
    expect(textoDoPrazo({ amount: 40, unit: "minutes" })).toBe("40 minutos");
    expect(textoDoPrazo({ amount: 15, unit: "days" })).toBe("15 dias");
  });
  it("`duration` vence quando vem", () => {
    expect(textoDoPrazo({ amount: 1, unit: "hours", duration: "1 hora útil" })).toBe("1 hora útil");
  });
  it("unidade desconhecida ou quantidade inválida não inventa texto", () => {
    expect(textoDoPrazo({ amount: 2, unit: "fortnights" })).toBeNull();
    expect(textoDoPrazo({ amount: 0, unit: "hours" })).toBeNull();
  });
});

describe("prazoDoItem", () => {
  it("tela de iPhone e reparo de placa", () => {
    expect(prazoDoItem({ category: "IPHONE", model: "iPhone XS", service: "TELA PREMIUM" }, indice)).toBe("1 hora");
    expect(prazoDoItem({ category: "IPHONE", model: "iPhone XS", service: "REPARO EM PLACA" }, indice)).toBe("3 dias");
  });
  it("tela Android depende da marca", () => {
    expect(prazoDoItem({ category: "MOTOROLA", model: "E40", service: "TELA" }, indice)).toBe("1 hora");
    // Samsung não está no índice deste teste: sem prazo, nunca o da Motorola.
    expect(prazoDoItem({ category: "SAMSUNG A & M", model: "A22", service: "TELA ORIGINAL" }, indice)).toBeNull();
  });
  it("tampa do iPhone depende do modelo", () => {
    expect(prazoDoItem({ category: "IPHONE", model: "iPhone 13 Pro", service: "TAMPA TRASEIRA" }, indice)).toBe("4 horas");
    expect(prazoDoItem({ category: "IPHONE", model: "iPhone XS", service: "TAMPA TRASEIRA" }, indice)).toBeNull();
  });
  it("acento e o '(À PARTIR DE)' casam", () => {
    expect(prazoDoItem({ category: "COMPUTADORES PC", model: "Serviços gerais", service: "8GB MEM DDR4 PC" }, indice)).toBe("40 minutos");
    expect(prazoDoItem({ category: "NOTEBOOKS", model: "Serviços gerais", service: "REPARO DE PLACA NOTE COMUM (À PARTIR DE)" }, indice)).toBe("15 dias");
  });
  it("sem regra fica sem prazo (vidro, Apple Watch)", () => {
    expect(prazoDoItem({ category: "IPHONE", model: "iPhone XS", service: "VIDRO" }, indice)).toBeNull();
    expect(prazoDoItem({ category: "APPLE WATCH", model: "Series 5", service: "TELA" }, indice)).toBeNull();
  });
});

describe("paraProdutoExternoVirabc", () => {
  it("vira serviço com nome serviço + modelo e preço em reais", () => {
    const p = paraProdutoExternoVirabc(
      { id: "IPHONE:I12", category: "IPHONE", model: "iPhone XS", service: "CONECTOR DE CARGA", priceCents: 39000, display: null },
      indice
    );
    expect(p).toMatchObject({
      codigo: "IPHONE:I12",
      nome: "CONECTOR DE CARGA iPhone XS",
      precoVenda: 390,
      quantidade: null,
      categoria: "IPHONE",
      tipo: "servico",
      textoDoPreco: null
    });
  });
  it("'Serviços gerais' fica só com o nome do serviço", () => {
    const p = paraProdutoExternoVirabc(
      { id: "SERVIÇOS:B5", category: "COMPUTADORES PC", model: "Serviços gerais", service: "4GB MEM DDR3 PC", priceCents: 25000 },
      indice
    );
    expect(p.nome).toBe("4GB MEM DDR3 PC");
    expect(p.prazo).toBe("40 minutos");
  });
  it("sem preço: ativo, preço nulo e o texto da loja", () => {
    const p = paraProdutoExternoVirabc(
      { id: "SAMSUNG A & M:B56", category: "SAMSUNG A & M", model: "M31", service: "TELA ORIGINAL", priceCents: null, display: "CONSULTAR" },
      indice
    );
    expect(p.precoVenda).toBeNull();
    expect(p.textoDoPreco).toBe("CONSULTAR");
    expect(p.ativo).toBe(true);
  });
});

describe("motivoDoErroVirabc", () => {
  it("traduz os códigos documentados", () => {
    expect(motivoDoErroVirabc({ response: { status: 401 } }, "preços")).toMatch(/token/);
    expect(motivoDoErroVirabc({ response: { status: 503 } }, "prazos")).toMatch(/indisponível/);
  });
});
