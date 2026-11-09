jest.mock("../../../models/FiscalSetting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceInvoice", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: {} }));
jest.mock("../../../helpers/segredoDeIntegracao", () => ({ decifrar: (v: string) => v }));
jest.mock("../certificadoA1", () => ({
  CertificadoInvalido: class extends Error {},
  abrirChaveECertificado: () => ({ chavePem: "K", certificadoPem: "C", certificadoBase64: "B" })
}));
jest.mock("../assinarDps", () => ({ assinarDps: (xml: string) => `${xml}<Signature/>` }));
jest.mock("../sefinNacional", () => ({
  enviarDps: jest.fn(),
  consultarDps: jest.fn(),
  buscarNfse: jest.fn(),
  baixarDanfse: jest.fn().mockResolvedValue({ tipo: "indisponivel", motivo: "teste" })
}));
jest.mock("../ConfiguracaoFiscalService", () => ({
  paraTela: () => ({ faltando: [] }),
  reservarNumeroDps: jest.fn(async () => ({ serie: "1", numero: 7 }))
}));

import FiscalSetting from "../../../models/FiscalSetting";
import ServiceInvoice from "../../../models/ServiceInvoice";
import ServiceOrder from "../../../models/ServiceOrder";
import { consultarDps, enviarDps } from "../sefinNacional";
import { reservarNumeroDps } from "../ConfiguracaoFiscalService";
import { consultarNfse, emitirNfseDaOs } from "../EmitirNfseService";

const mock = (fn: any) => fn as jest.Mock;

const CFG: any = {
  ambiente: "homologacao",
  cnpj: "11222333000181",
  codigoMunicipio: "1302603",
  simplesNacional: 1,
  regimeEspecial: 0,
  codigoServico: "140101",
  certificadoPfx: "cGZ4",
  certificadoSenha: "s",
  certificadoValidoAte: new Date("2099-01-01")
};

const osCom = (extra: any = {}): any => {
  const dados = {
    id: 10,
    number: 55,
    customerName: "Ana",
    customerDocument: "529.982.247-25",
    discount: 0,
    items: [{ type: "servico", description: "Troca de tela", quantity: 1, unitPrice: 150 }],
    ...extra
  };
  return { ...dados, get: () => dados };
};

const notaFalsa = (): any => {
  const n: any = { id: 1, ambiente: "homologacao", status: "processando", numeroDps: 7, serie: "1" };
  n.update = jest.fn(async (v: any) => Object.assign(n, v));
  return n;
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(FiscalSetting.findOne).mockResolvedValue(CFG);
  mock(ServiceInvoice.findOne).mockResolvedValue(null);
});

describe("emitirNfseDaOs", () => {
  it("GRAVA a nota como processando ANTES de enviar, e aplica a autorização", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom());
    const nota = notaFalsa();
    const ordem: string[] = [];
    mock(ServiceInvoice.create).mockImplementation(async (v: any) => {
      ordem.push("gravou");
      expect(v).toMatchObject({ status: "processando", numeroDps: 7, valorServico: 150 });
      expect(v.dpsXml).toContain("<Signature/>");
      return Object.assign(nota, v);
    });
    mock(enviarDps).mockImplementation(async () => {
      ordem.push("enviou");
      return { tipo: "autorizada", chaveAcesso: "CHAVE", numeroNfse: "123", nfseXml: "<NFSe/>", alertas: [] };
    });

    const r = await emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 });

    expect(ordem).toEqual(["gravou", "enviou"]);
    expect(r).toMatchObject({ status: "autorizada", numeroNfse: "123", chaveAcesso: "CHAVE" });
    expect(r).not.toHaveProperty("dpsXml");
  });

  it("rejeição fica registrada com o motivo do portal", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom());
    const nota = notaFalsa();
    mock(ServiceInvoice.create).mockImplementation(async (v: any) => Object.assign(nota, v));
    mock(enviarDps).mockResolvedValue({ tipo: "rejeitada", motivo: "[E1] CNPJ inválido", codigos: ["E1"] });
    const r = await emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 });
    expect(r).toMatchObject({ status: "rejeitada", motivo: "[E1] CNPJ inválido" });
  });

  it("sem resposta do portal a nota FICA processando", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom());
    const nota = notaFalsa();
    mock(ServiceInvoice.create).mockImplementation(async (v: any) => Object.assign(nota, v));
    mock(enviarDps).mockResolvedValue({ tipo: "incerto", motivo: "O portal não respondeu a tempo." });
    const r = await emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 });
    expect(r.status).toBe("processando");
    expect(r.motivo).toMatch(/Consultar no portal/);
  });

  it("pendência bloqueia ANTES de reservar número", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom({ items: [] }));
    await expect(emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 })).rejects.toMatchObject({
      message: expect.stringMatching(/Sem valor de serviço/)
    });
    expect(reservarNumeroDps).not.toHaveBeenCalled();
  });

  it("O.S. com nota autorizada não emite outra", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom());
    mock(ServiceInvoice.findOne).mockResolvedValue({ status: "autorizada", numeroNfse: "9" });
    await expect(emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 })).rejects.toMatchObject({
      message: expect.stringMatching(/já tem a NFS-e nº 9/)
    });
    expect(reservarNumeroDps).not.toHaveBeenCalled();
  });

  it("emissão sem resposta pendente bloqueia uma nova", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(osCom());
    mock(ServiceInvoice.findOne).mockResolvedValue({ status: "processando" });
    await expect(emitirNfseDaOs({ serviceOrderId: 10, companyId: 1, userId: 2 })).rejects.toMatchObject({
      message: expect.stringMatching(/Consultar no portal/)
    });
  });
});

describe("consultarNfse", () => {
  it("DPS não encontrada: reenvia a MESMA DPS, nunca uma nova", async () => {
    const nota = notaFalsa();
    nota.idDps = "DPS123";
    nota.dpsXml = "<DPS>assinada</DPS>";
    mock(ServiceInvoice.findOne).mockResolvedValue(nota);
    mock(consultarDps).mockResolvedValue({ tipo: "nao_encontrada" });
    mock(enviarDps).mockResolvedValue({ tipo: "autorizada", chaveAcesso: "C", numeroNfse: "5", nfseXml: null, alertas: [] });

    const r = await consultarNfse(1, 1);

    expect(mock(enviarDps).mock.calls[0][2]).toBe("<DPS>assinada</DPS>");
    expect(reservarNumeroDps).not.toHaveBeenCalled();
    expect(r.status).toBe("autorizada");
  });
});
