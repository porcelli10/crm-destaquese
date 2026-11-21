jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));
jest.mock("../ServiceOrderNotificationSettings", () => ({
  ShowServiceOrderNotificationsService: jest.fn()
}));
jest.mock("../serviceOrderNotifications", () => ({
  renderNotificationMessage: jest.fn((texto: string) => texto)
}));
jest.mock("../ResolverDestinoDaOsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({
  ultimaEntradaDoTicket: jest.fn()
}));

import { ShowServiceOrderNotificationsService } from "../ServiceOrderNotificationSettings";
import ResolverDestinoDaOsService from "../ResolverDestinoDaOsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import { ultimaEntradaDoTicket } from "../../MessageServices/UltimaEntradaDoTicketService";
import { logger } from "../../../utils/logger";
import KanbanAutomation from "../../../models/KanbanAutomation";
import NotifyServiceOrderStatusService from "../NotifyServiceOrderStatusService";

const automacoesDaColuna = KanbanAutomation.count as jest.Mock;

const avisos = ShowServiceOrderNotificationsService as unknown as jest.Mock;
const resolver = ResolverDestinoDaOsService as unknown as jest.Mock;
const showTicket = ShowTicketService as unknown as jest.Mock;
const texto = SendWhatsAppMessage as unknown as jest.Mock;
const template = EnviarTemplatePeloCanal as unknown as jest.Mock;
const ultimaEntrada = ultimaEntradaDoTicket as unknown as jest.Mock;

const HA_UMA_HORA = () => new Date(Date.now() - 60 * 60 * 1000);
const HA_TRES_DIAS = () => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

const os = { id: 3237 } as any;
const avisar = (status = "concluido") =>
  NotifyServiceOrderStatusService({ serviceOrder: os, companyId: 23, status });

describe("NotifyServiceOrderStatusService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(logger, "error").mockImplementation(() => logger as any);
    jest.spyOn(logger, "warn").mockImplementation(() => logger as any);
    jest.spyOn(logger, "info").mockImplementation(() => logger as any);
    avisos.mockResolvedValue({
      concluido: {
        enabled: true,
        message: "serviço finalizado",
        templateName: "pronto_retirada"
      },
      avaliacao: { enabled: true, message: "estamos avaliando" },
      orcamento: { enabled: false, message: "orçamento" }
    });
    resolver.mockResolvedValue({ ticketId: 262099 });
    showTicket.mockResolvedValue({ id: 262099, whatsapp: { channel: "official" } });
    texto.mockResolvedValue(undefined);
    template.mockResolvedValue(undefined);
    automacoesDaColuna.mockResolvedValue(0);
  });

  it("loja com automação ATIVA do Kanban mandando o mesmo template: O.S. fica no texto livre (não sai em dobro)", async () => {
    ultimaEntrada.mockResolvedValue(null);
    automacoesDaColuna.mockResolvedValue(1);

    await avisar();

    expect(automacoesDaColuna).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: 23, active: true })
      })
    );
    expect(template).not.toHaveBeenCalled();
    expect(texto).toHaveBeenCalledTimes(1);
  });

  it("não conseguiu conferir a automação da coluna: não arrisca o dobro, vai de texto livre", async () => {
    ultimaEntrada.mockResolvedValue(null);
    automacoesDaColuna.mockRejectedValue(new Error("banco fora"));

    await avisar();

    expect(template).not.toHaveBeenCalled();
    expect(texto).toHaveBeenCalledTimes(1);
  });

  it("janela ABERTA nem consulta a automação da coluna", async () => {
    ultimaEntrada.mockResolvedValue(HA_UMA_HORA());

    await avisar();

    expect(automacoesDaColuna).not.toHaveBeenCalled();
  });

  it("janela ABERTA: sai o texto livre, sem template", async () => {
    ultimaEntrada.mockResolvedValue(HA_UMA_HORA());

    await avisar();

    expect(template).not.toHaveBeenCalled();
    expect(texto).toHaveBeenCalledWith(
      expect.objectContaining({ body: "serviço finalizado", autor: { origin: "system" } })
    );
  });

  it("janela FECHADA com template do status: sai o template e NÃO o texto livre", async () => {
    ultimaEntrada.mockResolvedValue(HA_TRES_DIAS());

    await avisar();

    expect(template).toHaveBeenCalledWith(
      expect.objectContaining({
        templateName: "pronto_retirada",
        languageCode: "pt_BR",
        autor: { origin: "system" }
      })
    );
    expect(texto).not.toHaveBeenCalled();
  });

  it("cliente de balcão (nunca escreveu) conta como janela fechada", async () => {
    ultimaEntrada.mockResolvedValue(null);

    await avisar();

    expect(template).toHaveBeenCalledTimes(1);
    expect(texto).not.toHaveBeenCalled();
  });

  it("template recusado pela Meta: registra e cai no texto livre de antes", async () => {
    ultimaEntrada.mockResolvedValue(null);
    template.mockRejectedValue(new Error("(#132001) Template name does not exist"));

    await avisar();

    expect(template).toHaveBeenCalledTimes(1);
    expect(texto).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("pronto_retirada"));
  });

  it("status SEM template segue como texto livre, sem consultar a janela", async () => {
    await avisar("avaliacao");

    expect(ultimaEntrada).not.toHaveBeenCalled();
    expect(template).not.toHaveBeenCalled();
    expect(texto).toHaveBeenCalledTimes(1);
  });

  it("canal sem janela (uazapi) nunca usa template", async () => {
    showTicket.mockResolvedValue({ id: 262099, whatsapp: { channel: "uazapi" } });

    await avisar();

    expect(ultimaEntrada).not.toHaveBeenCalled();
    expect(template).not.toHaveBeenCalled();
    expect(texto).toHaveBeenCalledTimes(1);
  });

  it("aviso DESLIGADO não envia nada", async () => {
    await avisar("orcamento");

    expect(resolver).not.toHaveBeenCalled();
    expect(template).not.toHaveBeenCalled();
    expect(texto).not.toHaveBeenCalled();
  });

  it("sem atendimento para o cliente não envia nada", async () => {
    resolver.mockResolvedValue({ ticketId: null, motivo: "sem_atendimento" });

    await avisar();

    expect(template).not.toHaveBeenCalled();
    expect(texto).not.toHaveBeenCalled();
  });
});
