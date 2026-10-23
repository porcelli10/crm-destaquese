import {
  erroDoCarrossel,
  montarComponentesDoCarrossel,
  cardsDoTemplate,
  ehCarrossel,
  variaveisDe,
  cardsDoEnvioVazios,
  variaveisDosCardsEmBranco,
  cardsParaEnvio,
} from "../carrosselDeTemplate";

// O arquivo é só um marcador; o formato vem desta função, como no modal.
const formatoDe = (arquivo) => arquivo.formato;
const img = { formato: "IMAGE" };
const card = (extra = {}) => ({ arquivo: img, texto: "", exemplos: {}, links: [], ...extra });
const base = (extra = {}) => ({
  corpo: "Confira as ofertas",
  exemplosDoCorpo: {},
  cards: [card(), card()],
  botoes: [{ tipo: "QUICK_REPLY", texto: "Quero" }],
  ...extra,
});

describe("erroDoCarrossel", () => {
  it("aceita o carrossel mínimo", () => {
    expect(erroDoCarrossel(base(), formatoDe)).toBe("");
  });

  it("exige de 2 a 10 cards", () => {
    expect(erroDoCarrossel(base({ cards: [card()] }), formatoDe)).toMatch(/pelo menos 2/);
    expect(
      erroDoCarrossel(base({ cards: Array.from({ length: 11 }, () => card()) }), formatoDe)
    ).toMatch(/no máximo 10/);
  });

  it("recusa card sem mídia, PDF e mistura de imagem com vídeo", () => {
    expect(erroDoCarrossel(base({ cards: [card(), card({ arquivo: null })] }), formatoDe)).toMatch(
      /card 2/
    );
    expect(
      erroDoCarrossel(base({ cards: [card(), card({ arquivo: { formato: "DOCUMENT" } })] }), formatoDe)
    ).toMatch(/imagem \(JPG\/PNG\) ou vídeo/);
    expect(
      erroDoCarrossel(base({ cards: [card(), card({ arquivo: { formato: "VIDEO" } })] }), formatoDe)
    ).toMatch(/mesmo tipo/);
  });

  it("texto em um card obriga texto em todos, e respeita 160", () => {
    expect(erroDoCarrossel(base({ cards: [card({ texto: "a" }), card()] }), formatoDe)).toMatch(
      /todos precisam/
    );
    expect(
      erroDoCarrossel(
        base({ cards: [card({ texto: "x".repeat(161) }), card({ texto: "b" })] }),
        formatoDe
      )
    ).toMatch(/160/);
  });

  it("pede exemplo das variáveis do corpo e do card", () => {
    expect(erroDoCarrossel(base({ corpo: "Oi {{1}}" }), formatoDe)).toMatch(/texto principal/);
    expect(
      erroDoCarrossel(
        base({ cards: [card({ texto: "R$ {{1}}" }), card({ texto: "R$ {{1}}", exemplos: { 1: "9" } })] }),
        formatoDe
      )
    ).toMatch(/card 1/);
  });

  it("botão de link exige https em todos os cards", () => {
    const botoes = [{ tipo: "URL", texto: "Ver" }];
    expect(
      erroDoCarrossel(base({ botoes, cards: [card({ links: ["https://a.com/1"] }), card()] }), formatoDe)
    ).toMatch(/card 2/);
    expect(
      erroDoCarrossel(
        base({
          botoes,
          cards: [card({ links: ["https://a.com/1"] }), card({ links: ["http://a.com/2"] })],
        }),
        formatoDe
      )
    ).toMatch(/https/);
    expect(
      erroDoCarrossel(
        base({
          botoes,
          cards: [card({ links: ["https://a.com/1"] }), card({ links: ["https://a.com/2"] })],
        }),
        formatoDe
      )
    ).toBe("");
  });

  it("card sem botão é recusado (a Meta exige)", () => {
    expect(erroDoCarrossel(base({ botoes: [] }), formatoDe)).toMatch(/pelo menos um botão/);
  });

  it("no máximo 2 botões, sem texto repetido", () => {
    const q = (texto) => ({ tipo: "QUICK_REPLY", texto });
    expect(erroDoCarrossel(base({ botoes: [q("a"), q("b"), q("c")] }), formatoDe)).toMatch(/2 botões/);
    expect(erroDoCarrossel(base({ botoes: [q("Quero"), q("quero")] }), formatoDe)).toMatch(/dois botões/);
  });
});

describe("montarComponentesDoCarrossel", () => {
  it("monta no formato da Meta, com o link próprio de cada card", () => {
    const comps = montarComponentesDoCarrossel(
      base({
        corpo: "Oi {{1}}",
        exemplosDoCorpo: { 1: "Ana" },
        cards: [
          card({ texto: "Tela {{1}}", exemplos: { 1: "A11" }, links: [null, "https://a.com/1"] }),
          card({ texto: "Bateria", links: [null, "https://a.com/2"] }),
        ],
        botoes: [
          { tipo: "QUICK_REPLY", texto: "Quero" },
          { tipo: "URL", texto: "Ver" },
        ],
      }),
      [
        { handle: "h1", format: "IMAGE" },
        { handle: "h2", format: "IMAGE" },
      ]
    );
    expect(comps[0]).toEqual({ type: "BODY", text: "Oi {{1}}", example: { body_text: [["Ana"]] } });
    expect(comps[1].type).toBe("CAROUSEL");
    expect(comps[1].cards[0].components).toEqual([
      { type: "HEADER", format: "IMAGE", example: { header_handle: ["h1"] } },
      { type: "BODY", text: "Tela {{1}}", example: { body_text: [["A11"]] } },
      {
        type: "BUTTONS",
        buttons: [
          { type: "QUICK_REPLY", text: "Quero" },
          { type: "URL", text: "Ver", url: "https://a.com/1" },
        ],
      },
    ]);
    expect(comps[1].cards[1].components[2].buttons[1].url).toBe("https://a.com/2");
  });

  it("sem texto e sem botão, o card leva só o cabeçalho", () => {
    const comps = montarComponentesDoCarrossel(base({ botoes: [] }), [
      { handle: "h1", format: "VIDEO" },
      { handle: "h2", format: "VIDEO" },
    ]);
    expect(comps[1].cards[0].components).toEqual([
      { type: "HEADER", format: "VIDEO", example: { header_handle: ["h1"] } },
    ]);
  });
});

describe("leitura do template listado", () => {
  const listado = {
    components: [
      { type: "BODY", text: "Oi" },
      {
        type: "CAROUSEL",
        cards: [
          {
            components: [
              { type: "HEADER", format: "IMAGE" },
              { type: "BODY", text: "Tela" },
              { type: "BUTTONS", buttons: [{ type: "URL", text: "Ver", url: "https://a.com" }] },
            ],
          },
        ],
      },
    ],
  };

  it("reconhece e lê os cards", () => {
    expect(ehCarrossel(listado)).toBe(true);
    expect(ehCarrossel({ components: [{ type: "BODY" }] })).toBe(false);
    expect(cardsDoTemplate(listado)).toEqual([
      { formato: "IMAGE", texto: "Tela", botoes: [{ tipo: "URL", texto: "Ver", url: "https://a.com" }] },
    ]);
  });

  it("variáveis em ordem numérica, sem repetir", () => {
    expect(variaveisDe("{{10}} {{2}} {{2}}")).toEqual(["2", "10"]);
  });
});

describe("envio", () => {
  const tpl = {
    components: [
      { type: "BODY", text: "Oi" },
      {
        type: "CAROUSEL",
        cards: [
          { components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Tela {{1}}" }] },
          { components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Bateria" }] },
        ],
      },
    ],
  };

  it("um valor vazio por card do template", () => {
    expect(cardsDoEnvioVazios(tpl)).toEqual([
      { mediaAssetId: null, variaveis: {} },
      { mediaAssetId: null, variaveis: {} },
    ]);
  });

  it("aponta a variável de card em branco", () => {
    expect(variaveisDosCardsEmBranco(tpl, cardsDoEnvioVazios(tpl))).toEqual(["card 1: {{1}}"]);
    expect(variaveisDosCardsEmBranco(tpl, [{ variaveis: { 1: "A11" } }, {}])).toEqual([]);
  });

  it("monta o que vai ao backend", () => {
    expect(cardsParaEnvio(tpl, [{ mediaAssetId: 5, variaveis: { 1: "A11" } }, {}])).toEqual([
      { mediaAssetId: 5, variaveis: { "{{1}}": "A11" } },
      { mediaAssetId: null, variaveis: undefined },
    ]);
  });
});
