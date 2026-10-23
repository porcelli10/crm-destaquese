import {
  cardsDoModelo,
  ehCarrossel,
  montarComponentesDoCarrosselParaEnvio,
  registroDoCarrossel
} from "../carrosselDoEnvio";

const modelo = {
  name: "vitrine",
  language: "pt_BR",
  components: [
    { type: "BODY", text: "Oi {{1}}, veja:" },
    {
      type: "CAROUSEL",
      cards: [
        {
          components: [
            { type: "HEADER", format: "IMAGE" },
            { type: "BODY", text: "Tela {{1}}" },
            {
              type: "BUTTONS",
              buttons: [
                { type: "QUICK_REPLY", text: "Quero" },
                { type: "URL", text: "Ver", url: "https://a.com/1" }
              ]
            }
          ]
        },
        {
          components: [
            { type: "HEADER", format: "IMAGE" },
            { type: "BODY", text: "Bateria {{1}}" },
            {
              type: "BUTTONS",
              buttons: [
                { type: "QUICK_REPLY", text: "Quero" },
                { type: "URL", text: "Ver", url: "https://a.com/2" }
              ]
            }
          ]
        }
      ]
    }
  ]
};

describe("carrosselDoEnvio", () => {
  it("lê a estrutura do template aprovado", () => {
    expect(ehCarrossel(modelo)).toBe(true);
    expect(ehCarrossel({ components: [{ type: "BODY", text: "x" }] })).toBe(false);
    expect(cardsDoModelo(modelo)[1]).toEqual({
      formato: "IMAGE",
      texto: "Bateria {{1}}",
      botoes: [
        { tipo: "QUICK_REPLY", texto: "Quero", url: undefined },
        { tipo: "URL", texto: "Ver", url: "https://a.com/2" }
      ]
    });
  });

  it("monta o envio no formato da Meta", () => {
    const comps = montarComponentesDoCarrosselParaEnvio(modelo, { 1: "Ana" }, [
      { mediaId: "m1", variaveis: { 1: "A11" } },
      { mediaId: "m2", variaveis: { 1: "A12" } }
    ]);
    expect(comps[0]).toEqual({ type: "body", parameters: [{ type: "text", text: "Ana" }] });
    expect(comps[1].type).toBe("carousel");
    expect(comps[1].cards[0]).toEqual({
      card_index: 0,
      components: [
        { type: "header", parameters: [{ type: "image", image: { id: "m1" } }] },
        { type: "body", parameters: [{ type: "text", text: "A11" }] },
        {
          type: "button",
          sub_type: "quick_reply",
          index: "0",
          parameters: [{ type: "payload", payload: "Quero" }]
        }
      ]
    });
    // link fixo não leva parâmetro nenhum
    expect(
      comps[1].cards[1].components.filter((c: any) => c.sub_type === "url")
    ).toHaveLength(0);
    expect(comps[1].cards[1].card_index).toBe(1);
  });

  it("vídeo vai como video", () => {
    const comVideo = JSON.parse(JSON.stringify(modelo).replace(/"IMAGE"/g, '"VIDEO"'));
    const comps = montarComponentesDoCarrosselParaEnvio(comVideo, undefined, [
      { mediaId: "m1" },
      { mediaId: "m2" }
    ]);
    expect(comps[0].type).toBe("carousel");
    expect(comps[0].cards[0].components[0].parameters[0]).toEqual({
      type: "video",
      video: { id: "m1" }
    });
  });

  it("recusa quantidade diferente e card sem mídia", () => {
    expect(() =>
      montarComponentesDoCarrosselParaEnvio(modelo, undefined, [{ mediaId: "m1" }])
    ).toThrow(/2 cards/);
    expect(() =>
      montarComponentesDoCarrosselParaEnvio(modelo, undefined, [
        { mediaId: "m1" },
        { mediaId: "" }
      ])
    ).toThrow(/card 2/);
  });

  it("registra o texto preenchido e os cards para a tela", () => {
    const r = registroDoCarrossel(modelo, "Oi {{1}}, veja:", { 1: "Ana" }, [
      { arquivo: "a.jpg", variaveis: { 1: "A11" } },
      { arquivo: "b.jpg" }
    ]);
    expect(r.body).toBe("Oi Ana, veja:");
    const dados = JSON.parse(r.dataJson);
    expect(dados.carrossel).toHaveLength(2);
    expect(dados.carrossel[0]).toMatchObject({ arquivo: "a.jpg", texto: "Tela A11" });
    // variável sem valor fica como está: frase pela metade não parece pronta
    expect(dados.carrossel[1].texto).toBe("Bateria {{1}}");
  });
});
