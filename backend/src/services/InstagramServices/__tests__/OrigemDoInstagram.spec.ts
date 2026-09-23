/*
 * O popup do Instagram entregava o resultado só ao painel (FRONTEND_URL). O
 * SaaS de agentes conecta o Instagram pela mesma API, sem o painel, e ficava
 * sem receber o `handle`. A origem de retorno agora viaja no state assinado,
 * e só vale se estiver na lista (INSTAGRAM_ORIGENS_EXTRAS).
 */
jest.mock("axios", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../libs/cache", () => ({ cacheLayer: {} }));
jest.mock("../../../config/auth", () => ({
  __esModule: true,
  default: { secret: "segredo-de-teste" }
}));
jest.mock("../instagramApi", () => ({
  __esModule: true,
  GRAPH_BASE: "https://graph.instagram.com",
  getInstagramApiVersion: () => "v25.0",
  subscribeInstagramAccount: jest.fn()
}));

import {
  origemPermitida,
  assinarState,
  lerState,
  UrlDeAutorizacaoService
} from "../InstagramConnectService";

const SAAS = "https://agentefixai.destaqueseagora.com.br";
const PAINEL = "https://atende.destaqueseagora.com.br";

beforeEach(() => {
  process.env.FRONTEND_URL = PAINEL;
  process.env.INSTAGRAM_ORIGENS_EXTRAS = `${SAAS}, https://outro.exemplo.com`;
  process.env.INSTAGRAM_APP_ID = "123";
  process.env.INSTAGRAM_APP_SECRET = "abc";
  process.env.INSTAGRAM_REDIRECT_URI = "https://api2.destaqueseagora.com.br/instagram/callback";
});

describe("origemPermitida", () => {
  it("aceita o painel e as origens extras, normalizando caminho e barra", () => {
    expect(origemPermitida(PAINEL)).toBe(PAINEL);
    expect(origemPermitida(`${SAAS}/painel?aba=conexoes`)).toBe(SAAS);
    expect(origemPermitida("https://outro.exemplo.com/")).toBe("https://outro.exemplo.com");
  });

  it("recusa origem fora da lista, malformada ou vazia", () => {
    expect(origemPermitida("https://site-qualquer.com")).toBeNull();
    expect(origemPermitida("http://agentefixai.destaqueseagora.com.br")).toBeNull();
    expect(origemPermitida("nao-e-url")).toBeNull();
    expect(origemPermitida("")).toBeNull();
    expect(origemPermitida(null)).toBeNull();
  });
});

describe("origem no state", () => {
  it("viaja assinada e volta no lerState", () => {
    expect(lerState(assinarState(7, 1, SAAS))).toEqual({ companyId: 7, origem: SAAS });
  });

  it("sem origem, o comportamento é o de sempre (painel)", () => {
    expect(lerState(assinarState(7, 1))).toEqual({ companyId: 7, origem: null });
  });

  it("origem que saiu da lista entre o pedido e a volta não é usada", () => {
    const state = assinarState(7, 1, SAAS);
    process.env.INSTAGRAM_ORIGENS_EXTRAS = "";
    expect(lerState(state).origem).toBeNull();
  });
});

describe("UrlDeAutorizacaoService", () => {
  it("origem fora da lista é erro explícito", () => {
    expect(() => UrlDeAutorizacaoService(7, 1, "https://site-qualquer.com")).toThrow();
  });

  it("origem permitida entra no state da URL", () => {
    const url = new URL(UrlDeAutorizacaoService(7, 1, SAAS));
    expect(lerState(url.searchParams.get("state") as string).origem).toBe(SAAS);
  });
});
