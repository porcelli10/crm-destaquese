/*
 * A resposta da página pública da roleta.
 *
 * Ela é montada por INCLUSÃO, campo a campo, e o teste existe para que continue
 * assim: o dia em que alguém devolver o registro inteiro e apagar dois campos,
 * a coluna seguinte que entrar no model sai pela rota pública sem ninguém
 * notar. O `weight` é a chance de cada prêmio, o `stock` é quantos brindes a
 * loja tem, e o `token` é o que está impresso no cartaz.
 */
jest.mock("../../../models/Roulette", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/RoulettePrize", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({ __esModule: true, default: {} }));

import ShowPublicRouletteService from "../ShowPublicRouletteService";
import Roulette from "../../../models/Roulette";

const findOne = Roulette.findOne as unknown as jest.Mock;

const roleta = (extra: any = {}) => ({
  id: 1,
  token: "9f2c1b0a9f2c1b0a9f2c1b0a9f2c1b0a",
  title: "Gire e ganhe!",
  subtitle: null,
  consentText: null,
  primaryColor: "#682EE3",
  requireEmail: true,
  cooldownHours: null,
  tagId: 7,
  whatsappId: 3,
  whatsappMessage: "Ganhei {{premio}}",
  googleReviewEnabled: false,
  googleReviewUrl: null,
  company: { name: "Ritech" },
  prizes: [
    { id: 1, label: "Brinde", color: "#111", weight: 5, stock: 10, stockUsed: 0, isLose: false, active: true },
    { id: 2, label: "Não foi dessa vez", color: "#222", weight: 1, stock: null, stockUsed: 0, isLose: true, active: true }
  ],
  ...extra
});

beforeEach(() => jest.clearAllMocks());

describe("o passo de avaliação do Google", () => {
  it("sai quando o interruptor está ligado e há link", async () => {
    findOne.mockResolvedValue(
      roleta({
        googleReviewEnabled: true,
        googleReviewUrl: "https://g.page/r/CdL_L0cmuYwPEAE/review"
      })
    );

    const r = await ShowPublicRouletteService("tok");

    expect(r.googleReviewUrl).toBe("https://g.page/r/CdL_L0cmuYwPEAE/review");
  });

  it("sai NORMALIZADO: o admin cola o link sem https", async () => {
    findOne.mockResolvedValue(
      roleta({
        googleReviewEnabled: true,
        googleReviewUrl: "g.page/r/CdL_L0cmuYwPEAE/review"
      })
    );

    const r = await ShowPublicRouletteService("tok");

    expect(r.googleReviewUrl).toBe("https://g.page/r/CdL_L0cmuYwPEAE/review");
  });

  it("NÃO sai com o interruptor ligado e sem link", async () => {
    // Este é o caso que a página não pode receber: com link nulo ela poria um
    // botão sem destino na frente do cadastro, e o formulário fica atrás dele.
    findOne.mockResolvedValue(
      roleta({ googleReviewEnabled: true, googleReviewUrl: null })
    );

    const r = await ShowPublicRouletteService("tok");

    expect(r.googleReviewUrl).toBeNull();
  });

  it("NÃO sai com o interruptor desligado, mesmo com link guardado", async () => {
    findOne.mockResolvedValue(
      roleta({
        googleReviewEnabled: false,
        googleReviewUrl: "https://g.page/r/CdL_L0cmuYwPEAE/review"
      })
    );

    const r = await ShowPublicRouletteService("tok");

    expect(r.googleReviewUrl).toBeNull();
  });
});

describe("o que NÃO pode sair pela rota pública", () => {
  it("não devolve chance, estoque, token nem configuração", async () => {
    findOne.mockResolvedValue(roleta());

    const r: any = await ShowPublicRouletteService("tok");

    for (const proibido of [
      "token",
      "tagId",
      "whatsappId",
      "cooldownHours",
      "whatsappMessage",
      "googleReviewEnabled"
    ]) {
      expect(Object.keys(r)).not.toContain(proibido);
    }

    for (const fatia of r.prizes) {
      expect(Object.keys(fatia)).not.toContain("weight");
      expect(Object.keys(fatia)).not.toContain("stock");
      expect(Object.keys(fatia)).not.toContain("stockUsed");
    }
  });

  it("roleta inexistente e desativada respondem a mesma coisa", async () => {
    findOne.mockResolvedValue(null);

    const erro = await ShowPublicRouletteService("tok").catch(e => e);

    // `toThrow(AppError)` não funciona neste projeto: AppError não estende
    // Error, e o jest relata "did not throw" mesmo com a promessa rejeitada.
    expect(erro).toMatchObject({ statusCode: 404 });
  });
});
