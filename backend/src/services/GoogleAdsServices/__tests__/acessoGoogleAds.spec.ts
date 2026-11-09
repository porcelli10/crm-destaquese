jest.mock("../../../models/GoogleAdsCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import GoogleAdsCredential from "../../../models/GoogleAdsCredential";
import { acessoDaEmpresa } from "../acessoGoogleAds";

const mock = (fn: any) => fn as jest.Mock;

/*
 * Com que login o CRM fala com o Google Ads de cada empresa (09/11/2026): o da
 * própria empresa, se ela conectou; senão, o da agência pelo MCC.
 */

const original = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.GOOGLE_ADS_AGENCIA_EMPRESA_ID = "1";
  process.env.GOOGLE_ADS_MCC_ID = "766-594-7037";
});
afterAll(() => {
  process.env = { ...original };
});

describe("acessoDaEmpresa", () => {
  it("empresa com Conta Google própria usa a dela, sem passar pela agência", async () => {
    const r = await acessoDaEmpresa(9, { refreshToken: "rt-loja", loginCustomerId: null } as any);
    expect(r).toEqual({ refreshToken: "rt-loja", loginCustomerId: null, daAgencia: false });
    expect(GoogleAdsCredential.findOne).not.toHaveBeenCalled();
  });

  it("sem login próprio, usa o da agência e o MCC", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue({ refreshToken: "rt-agencia" });
    const r = await acessoDaEmpresa(9, { refreshToken: null, customerId: "9095030903" } as any);
    expect(r).toEqual({ refreshToken: "rt-agencia", loginCustomerId: "7665947037", daAgencia: true });
    expect(mock(GoogleAdsCredential.findOne).mock.calls[0][0]).toEqual({ where: { companyId: 1 } });
  });

  it("empresa sem linha nenhuma também cai na agência", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue({ refreshToken: "rt-agencia" });
    const r = await acessoDaEmpresa(9, null);
    expect(r?.daAgencia).toBe(true);
  });

  it("agência sem conexão: nenhum login", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue(null);
    expect(await acessoDaEmpresa(9, null)).toBeNull();
  });

  it("a própria empresa da agência não 'herda' de si mesma", async () => {
    expect(await acessoDaEmpresa(1, { refreshToken: null } as any)).toBeNull();
    expect(GoogleAdsCredential.findOne).not.toHaveBeenCalled();
  });
});
