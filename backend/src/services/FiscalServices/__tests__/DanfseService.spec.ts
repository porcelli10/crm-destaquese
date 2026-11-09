jest.mock("../../../models/ServiceInvoice", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/FiscalSetting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../EmitirNfseService", () => ({ credencialDaEmpresa: () => ({}) }));
jest.mock("../PdfDaNfseService", () => ({
  GerarPdfDaNfseService: jest.fn(async () => ({ buffer: Buffer.from("%PDF-aux"), nome: "x.pdf" }))
}));
jest.mock("../sefinNacional", () => ({ baixarDanfse: jest.fn() }));

import ServiceInvoice from "../../../models/ServiceInvoice";
import FiscalSetting from "../../../models/FiscalSetting";
import { baixarDanfse } from "../sefinNacional";
import { pdfDaNota } from "../DanfseService";

const nota = (extra: any = {}) => ({
  id: 9,
  status: "autorizada",
  ambiente: "homologacao",
  chaveAcesso: "1".repeat(50),
  numeroNfse: "77",
  danfsePdf: null,
  update: jest.fn(),
  ...extra
});

describe("pdfDaNota", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (FiscalSetting.findOne as jest.Mock).mockResolvedValue({});
  });

  it("usa o DANFSe guardado sem ir ao portal", async () => {
    (ServiceInvoice.findOne as jest.Mock).mockResolvedValue(nota({ danfsePdf: Buffer.from("%PDF-ofc") }));
    const r = await pdfDaNota(9, 1, { exigirOficial: true });
    expect(r.oficial).toBe(true);
    expect(r.nome).toBe("DANFSe-77.pdf");
    expect(baixarDanfse).not.toHaveBeenCalled();
  });

  it("baixa do portal e GUARDA na nota", async () => {
    const n = nota();
    (ServiceInvoice.findOne as jest.Mock).mockResolvedValue(n);
    (baixarDanfse as jest.Mock).mockResolvedValue({ tipo: "ok", pdf: Buffer.from("%PDF-ofc") });
    const r = await pdfDaNota(9, 1, { exigirOficial: true });
    expect(r.oficial).toBe(true);
    expect(n.update).toHaveBeenCalledWith(expect.objectContaining({ danfsePdf: expect.any(Buffer) }));
  });

  it("para o CLIENTE: sem o oficial, recusa — nunca manda o auxiliar", async () => {
    (ServiceInvoice.findOne as jest.Mock).mockResolvedValue(nota());
    (baixarDanfse as jest.Mock).mockResolvedValue({ tipo: "indisponivel", motivo: "HTTP 503" });
    await expect(pdfDaNota(9, 1, { exigirOficial: true })).rejects.toMatchObject({
      message: expect.stringMatching(/só recebe o documento oficial/)
    });
  });

  it("para quem baixa: sem o oficial, entrega o auxiliar marcado", async () => {
    (ServiceInvoice.findOne as jest.Mock).mockResolvedValue(nota());
    (baixarDanfse as jest.Mock).mockResolvedValue({ tipo: "indisponivel", motivo: "HTTP 503" });
    const r = await pdfDaNota(9, 1, { exigirOficial: false });
    expect(r.oficial).toBe(false);
    expect(r.nome).toBe("NFSe-auxiliar-77.pdf");
  });
});
