// Secret novo só é gravado se o GestãoClick aceitar o par (2026-10-20: o
// navegador preencheu o campo com a senha do login e o salvar aceitou).
jest.mock("../gestaoClickClient", () => ({
  chamarGestaoClick: jest.fn(),
  normalizarBaseUrl: (v: string) => v,
  BASE_PADRAO: "https://api.beteltecnologia.com"
}));
jest.mock("../../../helpers/segredoDeIntegracao", () => ({ cifrar: (s: string) => `cifrado:${s}` }));
jest.mock("../../../models/GestaoClickIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));

import { chamarGestaoClick } from "../gestaoClickClient";
import GestaoClickIntegration from "../../../models/GestaoClickIntegration";
import { salvar } from "../GestaoClickIntegrationService";

const chamar = chamarGestaoClick as jest.Mock;
const model = GestaoClickIntegration as any;
const existente = () => ({
  accessToken: "a".repeat(40),
  baseUrl: "https://api.beteltecnologia.com",
  abrirOs: false,
  update: jest.fn()
});

beforeEach(() => jest.resetAllMocks());

describe("salvar — o secret novo é provado antes", () => {
  it("o GestãoClick recusou: nada é gravado e a frase diz isso", async () => {
    const e = existente();
    model.findOne.mockResolvedValue(e);
    chamar.mockRejectedValue(new Error("O GestãoClick recusou os tokens"));
    const erro: any = await salvar({ companyId: 87, secretToken: "1234567" }).catch(x => x);
    expect(erro.message).toContain("nada foi salvo");
    expect(e.update).not.toHaveBeenCalled();
  });

  it("aceitou: grava", async () => {
    const e = existente();
    model.findOne.mockResolvedValueOnce(e).mockResolvedValue({ ...e, secretToken: "x" });
    chamar.mockResolvedValue({ data: [] });
    await salvar({ companyId: 87, secretToken: "b".repeat(40) });
    expect(e.update).toHaveBeenCalledWith(expect.objectContaining({ secretToken: `cifrado:${"b".repeat(40)}` }));
  });

  it("secret em branco (o caso comum) não chama o GestãoClick", async () => {
    const e = existente();
    model.findOne.mockResolvedValue(e);
    await salvar({ companyId: 87, cadastrarLeads: true });
    expect(chamar).not.toHaveBeenCalled();
    expect(e.update).toHaveBeenCalled();
  });
});
