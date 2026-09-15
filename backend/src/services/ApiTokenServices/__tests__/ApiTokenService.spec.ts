jest.mock("../../../models/ApiToken", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    findByPk: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import ApiToken from "../../../models/ApiToken";
import Whatsapp from "../../../models/Whatsapp";
import { criar, revogar, resolverConexaoDoToken } from "../ApiTokenService";
import {
  gerarTokenDeApi,
  hashDoToken,
  ehTokenDeApi,
  prefixoVisivel,
  PREFIXO_DO_TOKEN
} from "../../../helpers/tokenDeApi";

const m = (fn: unknown) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  m(ApiToken.count).mockResolvedValue(0);
  m(ApiToken.findByPk).mockResolvedValue(null);
  m(ApiToken.update).mockResolvedValue([1]);
});

describe("helpers/tokenDeApi", () => {
  it("gera token com o prefixo, 128 bits, e nunca o mesmo duas vezes", () => {
    const a = gerarTokenDeApi();
    const b = gerarTokenDeApi();
    expect(a).toMatch(/^crm_[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
    expect(ehTokenDeApi(a)).toBe(true);
    expect(prefixoVisivel(a)).toBe(a.slice(0, 12));
  });

  it("o UUID da conexão NÃO é reconhecido como token de API", () => {
    expect(ehTokenDeApi("55502219-8478-4941-9e5c-7a0781a0a7ab")).toBe(false);
    expect(ehTokenDeApi("")).toBe(false);
    expect(ehTokenDeApi(undefined)).toBe(false);
    expect(PREFIXO_DO_TOKEN).toBe("crm_");
  });

  it("o hash é SHA-256 hex e determinístico", () => {
    expect(hashDoToken("x")).toBe(hashDoToken("x"));
    expect(hashDoToken("x")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDoToken("x")).not.toBe(hashDoToken("y"));
  });
});

describe("criar", () => {
  it("grava só o HASH e devolve o token em claro uma vez", async () => {
    m(ApiToken.create).mockImplementation(async (dados: any) => ({ id: 1, ...dados }));

    const { token, registro } = await criar({
      companyId: 21,
      userId: 5,
      name: "  Site  "
    });

    const gravado = m(ApiToken.create).mock.calls[0][0];
    expect(gravado.tokenHash).toBe(hashDoToken(token));
    expect(gravado).not.toHaveProperty("token");
    expect(JSON.stringify(gravado)).not.toContain(token);
    expect(gravado.name).toBe("Site");
    expect(gravado.whatsappId).toBeNull();
    expect(registro.prefix).toBe(token.slice(0, 12));
    expect(registro).not.toHaveProperty("tokenHash");
  });

  it("a conexão amarrada é procurada NA EMPRESA — id de outra empresa é recusado", async () => {
    m(Whatsapp.findOne).mockResolvedValue(null);

    const e = await criar({ companyId: 21, userId: 5, name: "x", whatsappId: 99 }).catch(x => x);

    expect(e.statusCode).toBe(404);
    expect(m(Whatsapp.findOne).mock.calls[0][0].where).toEqual({ id: 99, companyId: 21 });
    expect(ApiToken.create).not.toHaveBeenCalled();
  });

  it("recusa nome vazio e o teto de tokens ativos", async () => {
    expect((await criar({ companyId: 21, userId: 5, name: " " }).catch(x => x)).statusCode).toBe(400);

    m(ApiToken.count).mockResolvedValue(20);
    expect((await criar({ companyId: 21, userId: 5, name: "x" }).catch(x => x)).statusCode).toBe(400);
    expect(m(ApiToken.count).mock.calls[0][0].where).toEqual({ companyId: 21, revokedAt: null });
    expect(ApiToken.create).not.toHaveBeenCalled();
  });
});

describe("revogar", () => {
  it("carimba revokedAt em vez de apagar, e revogar de novo é sucesso", async () => {
    const t: any = { id: 3, name: "n8n", prefix: "crm_abc", revokedAt: null, update: jest.fn() };
    m(ApiToken.findOne).mockResolvedValue(t);

    await revogar(21, 3);
    expect(t.update).toHaveBeenCalledWith({ revokedAt: expect.any(Date) });
    expect(m(ApiToken.findOne).mock.calls[0][0].where).toEqual({ id: 3, companyId: 21 });

    t.revokedAt = new Date();
    t.update.mockClear();
    await revogar(21, 3);
    expect(t.update).not.toHaveBeenCalled();
  });

  it("token de outra empresa é 404", async () => {
    m(ApiToken.findOne).mockResolvedValue(null);
    expect((await revogar(21, 3).catch(x => x)).statusCode).toBe(404);
  });
});

describe("resolverConexaoDoToken", () => {
  const token = gerarTokenDeApi();

  it("procura pelo hash e só entre os NÃO revogados", async () => {
    m(ApiToken.findOne).mockResolvedValue(null);

    expect(await resolverConexaoDoToken(token)).toBeNull();
    expect(m(ApiToken.findOne).mock.calls[0][0].where).toEqual({
      tokenHash: hashDoToken(token),
      revokedAt: null
    });
  });

  it("token amarrado a uma conexão devolve ela", async () => {
    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: 34, lastUsedAt: null });
    m(Whatsapp.findOne).mockResolvedValue({ id: 34 });

    expect(await resolverConexaoDoToken(token)).toEqual({ whatsappId: 34, companyId: 21 });
    expect(m(Whatsapp.findOne).mock.calls[0][0].where).toEqual({ id: 34, companyId: 21 });
  });

  it("sem amarração cai na padrão da empresa, sem exigir CONNECTED", async () => {
    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: null, lastUsedAt: null });
    m(Whatsapp.findOne).mockResolvedValue({ id: 33 });

    expect(await resolverConexaoDoToken(token)).toEqual({ whatsappId: 33, companyId: 21 });
    const consulta = m(Whatsapp.findOne).mock.calls[0][0];
    expect(consulta.where).toEqual({ companyId: 21 });
    expect(consulta.order).toEqual([["isDefault", "DESC"], ["id", "ASC"]]);
  });

  it("conexão amarrada que sumiu cai na padrão — o token continua valendo", async () => {
    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: 99, lastUsedAt: null });
    m(Whatsapp.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 33 });

    expect(await resolverConexaoDoToken(token)).toEqual({ whatsappId: 33, companyId: 21 });
  });

  it("empresa sem conexão nenhuma devolve null", async () => {
    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: null, lastUsedAt: null });
    m(Whatsapp.findOne).mockResolvedValue(null);

    expect(await resolverConexaoDoToken(token)).toBeNull();
  });

  it("carimba lastUsedAt no máximo uma vez por minuto, e sem esperar", async () => {
    m(Whatsapp.findOne).mockResolvedValue({ id: 33 });

    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: null, lastUsedAt: new Date() });
    await resolverConexaoDoToken(token);
    expect(ApiToken.update).not.toHaveBeenCalled();

    m(ApiToken.findOne).mockResolvedValue({ id: 1, companyId: 21, whatsappId: null, lastUsedAt: null });
    await resolverConexaoDoToken(token);
    expect(m(ApiToken.update).mock.calls[0][1]).toMatchObject({ where: { id: 1 } });
  });
});
