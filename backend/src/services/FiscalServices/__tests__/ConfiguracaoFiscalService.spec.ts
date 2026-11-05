jest.mock("../../../models/FiscalSetting", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), sequelize: { query: jest.fn() } }
}));

import FiscalSetting from "../../../models/FiscalSetting";
import {
  paraTela,
  reservarNumeroDps,
  salvarConfiguracaoFiscal
} from "../ConfiguracaoFiscalService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe("paraTela", () => {
  it("nunca devolve o certificado nem a senha", () => {
    const tela: any = paraTela({
      ambiente: "homologacao",
      certificadoPfx: "iv:tag:cifra",
      certificadoSenha: "iv:tag:cifra",
      certificadoTitular: "LOJA",
      certificadoCnpj: "11222333000181",
      proximoNumeroDps: "7",
      aliquotaIss: "2.50"
    } as any);
    const json = JSON.stringify(tela);
    expect(json).not.toMatch(/iv:tag:cifra/);
    expect(tela.certificado).toMatchObject({ titular: "LOJA" });
    expect(tela.proximoNumeroDps).toBe(7);
    expect(tela.aliquotaIss).toBe(2.5);
  });

  it("sem configuração nasce em homologação, série 1, número 1", () => {
    expect(paraTela(null)).toMatchObject({
      ambiente: "homologacao",
      serieDps: "1",
      proximoNumeroDps: 1,
      regimeEspecial: 0
    });
  });
});

describe("salvarConfiguracaoFiscal", () => {
  it("o regime de apuração é limpo quando a situação GRAVADA não é ME/EPP", async () => {
    const atual: any = { simplesNacional: 2, update: jest.fn() };
    mock(FiscalSetting.findOne).mockResolvedValue(atual);
    await salvarConfiguracaoFiscal(1, { regimeApuracaoSN: 1 });
    expect(atual.update).toHaveBeenCalledWith({ regimeApuracaoSN: null });
  });

  it("erro de validação não grava nada", async () => {
    await expect(salvarConfiguracaoFiscal(1, { cnpj: "123" })).rejects.toBeTruthy();
    expect(FiscalSetting.findOne).not.toHaveBeenCalled();
  });
});

describe("reservarNumeroDps", () => {
  it("incrementa no banco, num UPDATE só, escopado pela empresa", async () => {
    mock(FiscalSetting.sequelize!.query).mockResolvedValue([{ serie: "1", numero: "41" }]);
    expect(await reservarNumeroDps(9)).toEqual({ serie: "1", numero: 41 });
    const [sql, opts] = mock(FiscalSetting.sequelize!.query).mock.calls[0];
    expect(sql).toMatch(/"proximoNumeroDps" = "proximoNumeroDps" \+ 1/);
    expect(sql).toMatch(/RETURNING/);
    expect(opts.replacements).toEqual({ companyId: 9 });
  });
});
