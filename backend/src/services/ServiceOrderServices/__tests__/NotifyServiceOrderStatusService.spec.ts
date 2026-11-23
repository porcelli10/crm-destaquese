jest.mock("../ServiceOrderNotificationSettings", () => ({
  ShowServiceOrderNotificationsService: jest.fn()
}));
jest.mock("../ResolverDestinoDaOsService", () => ({
  __esModule: true,
  default: jest.fn(),
  abrirAtendimentoParaOs: jest.fn()
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({
  ultimaEntradaDoTicket: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import NotifyServiceOrderStatusService from "../NotifyServiceOrderStatusService";
import { ShowServiceOrderNotificationsService } from "../ServiceOrderNotificationSettings";
import ResolverDestinoDaOsService, { abrirAtendimentoParaOs } from "../ResolverDestinoDaOsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import { ultimaEntradaDoTicket } from "../../MessageServices/UltimaEntradaDoTicketService";
import { parseNotificationConfig } from "../serviceOrderNotifications";

const mock = (fn: any) => fn as jest.Mock;
const os: any = { id: 9, number: 12, customerName: "Maria Silva", status: "concluido" };
const config = (template: any = null) =>
  parseNotificationConfig(
    JSON.stringify({ concluido: { enabled: true, message: "OS {{numero}} pronta", template } })
  );

describe("NotifyServiceOrderStatusService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(ResolverDestinoDaOsService).mockResolvedValue({ ticketId: 300, contactId: 70 });
    mock(ShowTicketService).mockResolvedValue({ id: 300, whatsapp: { channel: "official" } });
  });

  it("janela aberta: texto, como sempre", async () => {
    mock(ShowServiceOrderNotificationsService).mockResolvedValue(config({ name: "pronto_retirada" }));
    mock(ultimaEntradaDoTicket).mockResolvedValue(new Date());
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(SendWhatsAppMessage).toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("janela fechada com template: vai o template, com as variáveis da O.S.", async () => {
    mock(ShowServiceOrderNotificationsService).mockResolvedValue(
      config({ name: "os_pronta", languageCode: "pt_BR", variables: ["cliente", "inexistente"] })
    );
    mock(ultimaEntradaDoTicket).mockResolvedValue(new Date(Date.now() - 30 * 3600e3));
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
    const envio = mock(EnviarTemplatePeloCanal).mock.calls[0][0];
    expect(envio.templateName).toBe("os_pronta");
    // a variável desconhecida foi descartada; sobra uma posição
    expect(envio.components[0].parameters).toHaveLength(1);
  });

  it("janela fechada sem template: não tenta o texto", async () => {
    mock(ShowServiceOrderNotificationsService).mockResolvedValue(config(null));
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("contato sem atendimento só ganha atendimento se houver template", async () => {
    mock(ResolverDestinoDaOsService).mockResolvedValue({ contactId: 70 });
    mock(ShowServiceOrderNotificationsService).mockResolvedValue(config(null));
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(abrirAtendimentoParaOs).not.toHaveBeenCalled();

    mock(ShowServiceOrderNotificationsService).mockResolvedValue(config({ name: "os_pronta" }));
    mock(abrirAtendimentoParaOs).mockResolvedValue(301);
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(abrirAtendimentoParaOs).toHaveBeenCalledWith(70, 1);
    expect(EnviarTemplatePeloCanal).toHaveBeenCalled();
  });

  it("template em branco não vale", () => {
    expect(config({ name: "  " }).concluido.template).toBeNull();
  });

  it("concluído nasce com pronto_retirada; gravado null é sem template; o formato antigo vale", () => {
    expect(parseNotificationConfig(null).concluido.template?.name).toBe("pronto_retirada");
    expect(parseNotificationConfig(null).avaliacao.template).toBeNull();
    expect(config(null).concluido.template).toBeNull();
    const antigo = parseNotificationConfig(
      JSON.stringify({ concluido: { enabled: true, message: "x", templateName: "os_ok" } })
    );
    expect(antigo.concluido.template).toEqual({ name: "os_ok", languageCode: "pt_BR", variables: [] });
  });

  it("template recusado pela Meta cai no texto livre", async () => {
    mock(ShowServiceOrderNotificationsService).mockResolvedValue(config({ name: "pronto_retirada" }));
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);
    mock(EnviarTemplatePeloCanal).mockRejectedValueOnce(new Error("132001"));
    await NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 1, status: "concluido" });
    expect(SendWhatsAppMessage).toHaveBeenCalled();
  });
});
