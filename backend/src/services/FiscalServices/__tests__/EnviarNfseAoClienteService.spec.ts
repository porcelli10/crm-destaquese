jest.mock("fs", () => ({ ...jest.requireActual("fs"), writeFileSync: jest.fn() }));
jest.mock("../../../models/FiscalSetting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceInvoice", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({ ultimaEntradaDoTicket: jest.fn() }));
jest.mock("../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WbotServices/SendWhatsAppMedia", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({ uploadOfficialMedia: jest.fn(async () => "MEDIA1") }));
jest.mock("../../ServiceOrderServices/ResolverDestinoDaOsService", () => ({
  __esModule: true,
  default: jest.fn(),
  abrirAtendimentoParaOs: jest.fn(async () => 99)
}));
jest.mock("../../ServiceOrderServices/SendServiceOrderPdfService", () => ({
  quandoOClienteEscreveu: () => "O cliente escreveu há 3 dias."
}));
jest.mock("../DanfseService", () => ({
  pdfDaNota: jest.fn(async () => ({ buffer: Buffer.from("%PDF"), nome: "NFSe-77.pdf", oficial: true }))
}));
jest.mock("../TemplateDaNotaService", () => ({ statusDoTemplateDaNota: jest.fn() }));

import FiscalSetting from "../../../models/FiscalSetting";
import ServiceInvoice from "../../../models/ServiceInvoice";
import ServiceOrder from "../../../models/ServiceOrder";
import Whatsapp from "../../../models/Whatsapp";
import { ultimaEntradaDoTicket } from "../../MessageServices/UltimaEntradaDoTicketService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../../WbotServices/SendWhatsAppMedia";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import ResolverDestinoDaOsService, {
  abrirAtendimentoParaOs
} from "../../ServiceOrderServices/ResolverDestinoDaOsService";
import { statusDoTemplateDaNota } from "../TemplateDaNotaService";
import { EnviarNfseAoClienteService } from "../EnviarNfseAoClienteService";

const mock = (fn: any) => fn as jest.Mock;
const HA_3_DIAS = new Date(Date.now() - 3 * 24 * 3600 * 1000);

beforeEach(() => {
  jest.clearAllMocks();
  mock(ServiceInvoice.findOne).mockResolvedValue({
    id: 3,
    status: "autorizada",
    serviceOrderId: 10,
    numeroNfse: "77",
    tomadorNome: "Ana"
  });
  mock(ServiceOrder.findOne).mockResolvedValue({ id: 10, number: 55, customerName: "Ana" });
  mock(ResolverDestinoDaOsService).mockResolvedValue({ ticketId: 7, contactId: 5 });
  mock(ShowTicketService).mockResolvedValue({ id: 7, whatsappId: 2, whatsapp: { channel: "official" } });
  mock(Whatsapp.findByPk).mockResolvedValue({ id: 2 });
});

describe("EnviarNfseAoClienteService", () => {
  it("janela aberta: vai como mídia livre", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: null });
    mock(ultimaEntradaDoTicket).mockResolvedValue(new Date());
    const r = await EnviarNfseAoClienteService(3, 1);
    expect(r).toEqual({ ok: true, via: "midia" });
    expect(SendWhatsAppMedia).toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("janela fechada e sem template: não manda nada e diz para configurar", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: null });
    mock(ultimaEntradaDoTicket).mockResolvedValue(HA_3_DIAS);
    const r = await EnviarNfseAoClienteService(3, 1);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/template da nota não está configurado/);
    expect(SendWhatsAppMedia).not.toHaveBeenCalled();
  });

  it("janela fechada com template: PDF no cabeçalho e {{1}} nome, {{2}} número", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: "nota_fiscal_servico", templateNotaIdioma: "pt_BR" });
    mock(ultimaEntradaDoTicket).mockResolvedValue(HA_3_DIAS);
    const r = await EnviarNfseAoClienteService(3, 1);
    expect(r).toEqual({ ok: true, via: "template" });
    const envio = mock(EnviarTemplatePeloCanal).mock.calls[0][0];
    expect(envio.templateName).toBe("nota_fiscal_servico");
    const header = envio.components.find((c: any) => c.type === "header");
    expect(header.parameters[0].document.id).toBe("MEDIA1");
    const body = envio.components.find((c: any) => c.type === "body");
    expect(body.parameters.map((p: any) => p.text)).toEqual(["Ana", "77"]);
  });

  it("template em análise: devolve a frase, não lança", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: "nota_fiscal_servico" });
    mock(ultimaEntradaDoTicket).mockResolvedValue(HA_3_DIAS);
    mock(EnviarTemplatePeloCanal).mockRejectedValue(new Error("132001"));
    mock(statusDoTemplateDaNota).mockResolvedValue({ situacao: "em_analise" });
    const r = await EnviarNfseAoClienteService(3, 1);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/em análise/);
  });

  it("cliente sem conversa e template configurado: abre o atendimento", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: "nota_fiscal_servico" });
    mock(ResolverDestinoDaOsService).mockResolvedValue({ contactId: 5 });
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);
    await EnviarNfseAoClienteService(3, 1);
    expect(abrirAtendimentoParaOs).toHaveBeenCalledWith(5, 1);
  });

  it("cliente sem conversa e SEM template: não abre atendimento", async () => {
    mock(FiscalSetting.findOne).mockResolvedValue({ templateNotaNome: null });
    mock(ResolverDestinoDaOsService).mockResolvedValue({ contactId: 5 });
    const r = await EnviarNfseAoClienteService(3, 1);
    expect(abrirAtendimentoParaOs).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
  });
});
