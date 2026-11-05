jest.mock("../../../models/FiscalSetting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceInvoice", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn(), findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../helpers/segredoDeIntegracao", () => ({ decifrar: (v: string) => v }));
jest.mock("../certificadoA1", () => ({
  CertificadoInvalido: class extends Error {},
  abrirChaveECertificado: () => ({ chavePem: "K", certificadoPem: "C", certificadoBase64: "B" })
}));
jest.mock("../assinarDps", () => ({
  assinarDps: (x: string) => x,
  assinarXml: (x: string) => `${x}<Signature/>`
}));
jest.mock("../sefinNacional", () => ({
  enviarDps: jest.fn(),
  consultarDps: jest.fn(),
  buscarNfse: jest.fn(),
  enviarEvento: jest.fn()
}));
jest.mock("../ConfiguracaoFiscalService", () => ({
  paraTela: () => ({ faltando: [] }),
  reservarNumeroDps: jest.fn()
}));

import JSZip from "jszip";
import FiscalSetting from "../../../models/FiscalSetting";
import ServiceInvoice from "../../../models/ServiceInvoice";
import Company from "../../../models/Company";
import { enviarEvento } from "../sefinNacional";
import { cancelarNfse } from "../EmitirNfseService";
import { GerarPdfDaNfseService } from "../PdfDaNfseService";
import { ZipDosXmlsService } from "../ListarNotasFiscaisService";

const mock = (fn: any) => fn as jest.Mock;
const CFG: any = { cnpj: "11222333000181", certificadoPfx: "x", certificadoSenha: "s" };

const nota = (extra: any = {}): any => {
  const n: any = {
    id: 3,
    status: "autorizada",
    ambiente: "homologacao",
    chaveAcesso: "9".repeat(50),
    numeroNfse: "77",
    serie: "1",
    numeroDps: 12,
    valorServico: 140,
    tomadorNome: "Ana",
    dpsXml:
      "<vServ>150.00</vServ><vDescIncond>10.00</vDescIncond><xDescServ>Troca de tela</xDescServ>",
    nfseXml: "<NFSe/>",
    ...extra
  };
  n.update = jest.fn(async (v: any) => Object.assign(n, v));
  return n;
};

const JUSTIFICATIVA = "Valor lançado errado";

beforeEach(() => {
  jest.clearAllMocks();
  mock(FiscalSetting.findOne).mockResolvedValue(CFG);
});

describe("cancelarNfse", () => {
  it("só vira cancelada quando o portal registra o evento", async () => {
    const n = nota();
    mock(ServiceInvoice.findOne).mockResolvedValue(n);
    mock(enviarEvento).mockResolvedValue({ tipo: "registrado", eventoXml: "<evento/>" });
    const r = await cancelarNfse({ notaId: 3, companyId: 1, codigoMotivo: 1, justificativa: JUSTIFICATIVA });
    expect(r.status).toBe("cancelada");
    expect(n.eventoCancelamentoXml).toBe("<evento/>");
    expect(n.motivoCancelamento).toBe(`Erro na emissão: ${JUSTIFICATIVA}`);
  });

  it("recusa do portal: a nota CONTINUA autorizada e o motivo sobe", async () => {
    const n = nota();
    mock(ServiceInvoice.findOne).mockResolvedValue(n);
    mock(enviarEvento).mockResolvedValue({ tipo: "rejeitado", motivo: "Prazo expirado" });
    await expect(
      cancelarNfse({ notaId: 3, companyId: 1, codigoMotivo: 1, justificativa: JUSTIFICATIVA })
    ).rejects.toMatchObject({ message: expect.stringMatching(/Prazo expirado/) });
    expect(n.update).not.toHaveBeenCalled();
  });

  it("justificativa curta é recusada antes de falar com o portal", async () => {
    mock(ServiceInvoice.findOne).mockResolvedValue(nota());
    await expect(
      cancelarNfse({ notaId: 3, companyId: 1, codigoMotivo: 1, justificativa: "erro" })
    ).rejects.toBeTruthy();
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("nota que não está autorizada não é cancelada", async () => {
    mock(ServiceInvoice.findOne).mockResolvedValue(nota({ status: "rejeitada" }));
    await expect(
      cancelarNfse({ notaId: 3, companyId: 1, codigoMotivo: 1, justificativa: JUSTIFICATIVA })
    ).rejects.toMatchObject({ message: expect.stringMatching(/Só nota autorizada/) });
  });
});

describe("GerarPdfDaNfseService", () => {
  it("gera um PDF de verdade", async () => {
    mock(ServiceInvoice.findOne).mockResolvedValue(nota());
    mock(Company.findByPk).mockResolvedValue({ name: "Loja Teste" });
    const { buffer, nome } = await GerarPdfDaNfseService(3, 1);
    expect(buffer.slice(0, 4).toString()).toBe("%PDF");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(nome).toBe("NFSe-77.pdf");
  });

  it("nota rejeitada não tem PDF", async () => {
    mock(ServiceInvoice.findOne).mockResolvedValue(nota({ status: "rejeitada" }));
    await expect(GerarPdfDaNfseService(3, 1)).rejects.toBeTruthy();
  });
});

describe("ZipDosXmlsService", () => {
  it("leva a nota e, na cancelada, o evento junto", async () => {
    mock(ServiceInvoice.findAll).mockResolvedValue([
      nota(),
      nota({ id: 4, numeroNfse: "78", status: "cancelada", eventoCancelamentoXml: "<ev/>" })
    ]);
    const buffer = await ZipDosXmlsService({ companyId: 1, de: "2026-11-01", ate: "2026-11-30" });
    const zip = await JSZip.loadAsync(buffer);
    const nomes = Object.keys(zip.files);
    expect(nomes).toHaveLength(3);
    expect(nomes.some(n => n.endsWith("-cancelamento.xml"))).toBe(true);
  });

  it("data mal formatada é erro, não filtro silencioso", async () => {
    await expect(ZipDosXmlsService({ companyId: 1, de: "2026/11/01" })).rejects.toBeTruthy();
  });
});
