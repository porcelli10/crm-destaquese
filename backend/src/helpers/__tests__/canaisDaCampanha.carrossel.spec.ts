import {
  lerCardsDoCarrossel,
  normalizarCanais,
  oQueFaltaNoCanal
} from "../canaisDaCampanha";

describe("cards do carrossel na campanha", () => {
  it("lê o array da tela e o texto do banco, limpando o id da mídia", () => {
    const cards = [
      { mediaAssetId: "12", variaveis: { 1: { origem: "fixo", valor: "A11" } } },
      { mediaAssetId: -3 }
    ];
    expect(lerCardsDoCarrossel(cards)).toEqual([
      { mediaAssetId: 12, variaveis: { 1: { origem: "fixo", valor: "A11" } } },
      { mediaAssetId: null, variaveis: {} }
    ]);
    expect(lerCardsDoCarrossel(JSON.stringify(cards))?.[0].mediaAssetId).toBe(12);
  });

  it("nulo, vazio e lixo = não é carrossel", () => {
    expect(lerCardsDoCarrossel(null)).toBeNull();
    expect(lerCardsDoCarrossel([])).toBeNull();
    expect(lerCardsDoCarrossel("{quebrado")).toBeNull();
  });

  it("no máximo 10 cards", () => {
    expect(lerCardsDoCarrossel(Array.from({ length: 12 }, () => ({}))) || []).toHaveLength(10);
  });

  it("só o WhatsApp guarda cards, e guarda TEXTO", () => {
    const [sms, whatsapp] = normalizarCanais([
      { channel: "sms", message: "x", carouselCards: [{}] },
      { channel: "whatsapp", templateName: "vitrine", delayMinutes: 1, carouselCards: [{}, {}] }
    ]);
    expect(sms.carouselCards).toBeNull();
    expect(typeof whatsapp.carouselCards).toBe("string");
    expect(JSON.parse(whatsapp.carouselCards as string)).toHaveLength(2);
  });

  it("variável de card mal configurada diz QUAL card", () => {
    const [canal] = normalizarCanais([
      {
        channel: "whatsapp",
        templateName: "vitrine",
        carouselCards: [{}, { variaveis: { 1: { origem: "contato", campo: "nome" } } }]
      }
    ]);
    expect(oQueFaltaNoCanal(canal)).toMatch(/^Card 2:/);
  });
});
