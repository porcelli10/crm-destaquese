jest.mock("../../../config/auth", () => ({ __esModule: true, default: { secret: "teste", refreshSecret: "teste" } }));
jest.mock("../../../models/GoogleAdsCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../acessoGoogleAds", () => ({
  __esModule: true,
  acessoDaEmpresa: jest.fn(),
  empresaDaAgencia: jest.fn(() => 1)
}));
jest.mock("../googleAdsApi", () => {
  const real = jest.requireActual("../googleAdsApi");
  return {
    __esModule: true,
    ...real,
    obterAccessToken: jest.fn(async () => "tok"),
    statusDoVinculo: jest.fn(),
    convidarParaOMcc: jest.fn(),
    mccDaAgencia: jest.fn(() => "7665947037")
  };
});

import GoogleAdsCredential from "../../../models/GoogleAdsCredential";
import { acessoDaEmpresa } from "../acessoGoogleAds";
import { statusDoVinculo, convidarParaOMcc } from "../googleAdsApi";
import { ConviteService, EscolherService } from "../GoogleAdsConnectService";

const mock = (fn: any) => fn as jest.Mock;

const linha = (extra: any = {}) => ({
  companyId: 9,
  refreshToken: null,
  customerId: "9095030903",
  conversionActionId: "555",
  conversionActionName: "Venda no CRM",
  currencyCode: "BRL",
  active: true,
  update: jest.fn(),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(acessoDaEmpresa).mockResolvedValue({ refreshToken: "rt", loginCustomerId: "7665947037", daAgencia: true });
});

describe("convite para o MCC", () => {
  it("nível Exploração recusa: devolve o passo a passo com o id da agência", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue(linha());
    mock(statusDoVinculo).mockResolvedValue(null);
    mock(convidarParaOMcc).mockRejectedValue({
      response: { data: { error: { message: "This method is not allowed for use with explorer access. Please apply for basic or standard access." } } }
    });

    const r: any = await ConviteService(9);

    expect(r.enviado).toBe(false);
    expect(r.precisaDoCliente).toBe(true);
    expect(r.guia.mcc).toBe("766-594-7037");
    expect(r.guia.passos.join(" ")).toContain("766-594-7037");
  });

  it("com o nível Básico, o mesmo botão manda o convite", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue(linha());
    mock(statusDoVinculo).mockResolvedValue(null);
    mock(convidarParaOMcc).mockResolvedValue(undefined);

    const r: any = await ConviteService(9);

    expect(r.enviado).toBe(true);
    expect(convidarParaOMcc).toHaveBeenCalledWith("tok", "7665947037", "9095030903");
  });

  it("conta já vinculada: não convida de novo", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue(linha());
    mock(statusDoVinculo).mockResolvedValue("ACTIVE");

    const r: any = await ConviteService(9);

    expect(r.jaVinculado).toBe(true);
    expect(convidarParaOMcc).not.toHaveBeenCalled();
  });

  it("sem conta escolhida, pede o id antes", async () => {
    mock(GoogleAdsCredential.findOne).mockResolvedValue(linha({ customerId: null }));
    await expect(ConviteService(9)).rejects.toMatchObject({ message: expect.stringContaining("id da conta") });
  });
});

describe("escolher a conta", () => {
  it("trocar de conta limpa a ação de conversão — a da conta anterior não existe na nova", async () => {
    const l = linha();
    mock(GoogleAdsCredential.findOne).mockResolvedValue(l);

    await EscolherService(9, { customerId: "123-456-7890" });

    expect(l.update).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "1234567890", conversionActionId: null, conversionActionName: null })
    );
  });

  it("com o login da agência e sem linha, a linha nasce aqui", async () => {
    const nova = linha({ customerId: null, conversionActionId: null });
    mock(GoogleAdsCredential.findOne).mockResolvedValue(null);
    mock(GoogleAdsCredential.create).mockResolvedValue(nova);

    await EscolherService(9, { customerId: "9095030903" });

    expect(GoogleAdsCredential.create).toHaveBeenCalledWith(expect.objectContaining({ companyId: 9 }));
    expect(nova.update).toHaveBeenCalledWith(expect.objectContaining({ customerId: "9095030903" }));
  });
});
