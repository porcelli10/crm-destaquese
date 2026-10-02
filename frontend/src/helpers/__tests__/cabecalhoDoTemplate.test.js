import {
  tipoDoCabecalhoDeMidia,
  rodapeDoTemplate,
  botoesDoTemplate,
  previaDaMensagem,
} from "../cabecalhoDoTemplate";

const template = (components) => ({ name: "promo", components });

describe("tipoDoCabecalhoDeMidia", () => {
  it.each([
    ["IMAGE", "image"],
    ["VIDEO", "video"],
    ["DOCUMENT", "document"],
    ["image", "image"],
  ])("cabeçalho %s pede %s", (formato, esperado) => {
    expect(
      tipoDoCabecalhoDeMidia(template([{ type: "HEADER", format: formato }]))
    ).toBe(esperado);
  });

  it("cabeçalho de TEXTO ou localização não pede arquivo", () => {
    expect(
      tipoDoCabecalhoDeMidia(template([{ type: "HEADER", format: "TEXT" }]))
    ).toBeNull();
    expect(
      tipoDoCabecalhoDeMidia(template([{ type: "HEADER", format: "LOCATION" }]))
    ).toBeNull();
  });

  it("sem cabeçalho, ou sem template, não pede nada", () => {
    expect(tipoDoCabecalhoDeMidia(template([{ type: "BODY", text: "oi" }]))).toBeNull();
    expect(tipoDoCabecalhoDeMidia(undefined)).toBeNull();
    expect(tipoDoCabecalhoDeMidia({})).toBeNull();
  });
});

describe("rodapé e botões", () => {
  const t = template([
    { type: "BODY", text: "corpo" },
    { type: "FOOTER", text: "Responda SAIR para parar" },
    { type: "BUTTONS", buttons: [{ text: "Quero!" }, { text: "Depois" }] },
  ]);

  it("lê o rodapé", () => {
    expect(rodapeDoTemplate(t)).toBe("Responda SAIR para parar");
    expect(rodapeDoTemplate(template([]))).toBe("");
  });

  it("lê os rótulos dos botões, em ordem", () => {
    expect(botoesDoTemplate(t)).toEqual(["Quero!", "Depois"]);
    expect(botoesDoTemplate(template([]))).toEqual([]);
  });
});

describe("previaDaMensagem", () => {
  const t = template([
    { type: "BODY", text: "Olá, {{1}}! A promoção {{2}} vai até {{3}}." },
  ]);

  it("texto fixo mostra o texto; do contato mostra um marcador", () => {
    expect(
      previaDaMensagem(t, {
        1: { origem: "contato", campo: "primeiroNome", padrao: "cliente" },
        2: { origem: "fixo", valor: "de Outubro" },
        3: { origem: "contato", campo: "numero" },
      })
    ).toBe("Olá, [primeiro nome]! A promoção de Outubro vai até [número do contato].");
  });

  it("variável sem configuração continua como {{n}} — frase que parece pronta e não está", () => {
    expect(previaDaMensagem(t, { 2: { origem: "fixo", valor: "X" } })).toBe(
      "Olá, {{1}}! A promoção X vai até {{3}}."
    );
  });

  it("texto fixo em branco também não some", () => {
    expect(previaDaMensagem(t, { 1: { origem: "fixo", valor: "  " } })).toContain("{{1}}");
  });

  it("template sem corpo devolve vazio", () => {
    expect(previaDaMensagem(template([]), {})).toBe("");
  });
});
