jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../ResolverDestinoDaOsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../serviceOrderTemplate", () => ({
  variaveisDoTemplate: jest.fn()
}));
jest.mock("../../../helpers/variaveisDeTemplate", () => ({
  montarComponentes: jest.fn(() => [])
}));

import Setting from "../../../models/Setting";
import ServiceOrder from "../../../models/ServiceOrder";
import ResolverDestinoDaOsService from "../ResolverDestinoDaOsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import { variaveisDoTemplate } from "../serviceOrderTemplate";
import { logger } from "../../../utils/logger";
import EnviarFollowupDaOsService from "../EnviarFollowupDaOsService";

const settingFindAll = Setting.findAll as jest.Mock;
const osFindAll = ServiceOrder.findAll as jest.Mock;
const resolver = ResolverDestinoDaOsService as unknown as jest.Mock;
const showTicket = ShowTicketService as unknown as jest.Mock;
const enviar = EnviarTemplatePeloCanal as unknown as jest.Mock;
const variaveis = variaveisDoTemplate as unknown as jest.Mock;

const configLigada = JSON.stringify({
  enabled: true,
  name: "pos_venda_7_dias",
  dias: 7,
  languageCode: "pt_BR",
  variables: ["cliente"]
});

const osFake = () => ({ id: 55, update: jest.fn() });

describe("EnviarFollowupDaOsService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(logger, "error").mockImplementation(() => logger as any);
    jest.spyOn(logger, "warn").mockImplementation(() => logger as any);
    jest.spyOn(logger, "info").mockImplementation(() => logger as any);
    resolver.mockResolvedValue({ ticketId: 10 });
    showTicket.mockResolvedValue({ id: 10, whatsapp: { channel: "official" } });
    variaveis.mockReturnValue({ variaveis: { "1": "Maria" }, vazias: [] });
    enviar.mockResolvedValue(undefined);
  });

  it("só processa empresa com a opção LIGADA", async () => {
    settingFindAll.mockResolvedValue([
      { companyId: 1, value: configLigada },
      { companyId: 2, value: JSON.stringify({ enabled: false }) }
    ]);
    osFindAll.mockResolvedValue([]);

    await EnviarFollowupDaOsService();

    // Uma só busca de O.S. (a da empresa ligada); a desligada nem é consultada.
    expect(osFindAll).toHaveBeenCalledTimes(1);
    expect(osFindAll.mock.calls[0][0].where.companyId).toBe(1);
  });

  it("envia o template e CARIMBA followupEnviadoAt no sucesso", async () => {
    settingFindAll.mockResolvedValue([{ companyId: 1, value: configLigada }]);
    const os = osFake();
    osFindAll.mockResolvedValue([os]);

    await EnviarFollowupDaOsService();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0].templateName).toBe("pos_venda_7_dias");
    expect(os.update).toHaveBeenCalledWith(
      expect.objectContaining({ followupEnviadoAt: expect.any(Date) })
    );
  });

  it("variável vazia PULA a O.S. (não manda, não carimba)", async () => {
    settingFindAll.mockResolvedValue([{ companyId: 1, value: configLigada }]);
    const os = osFake();
    osFindAll.mockResolvedValue([os]);
    variaveis.mockReturnValue({ variaveis: {}, vazias: ["cliente"] });

    await EnviarFollowupDaOsService();

    expect(enviar).not.toHaveBeenCalled();
    expect(os.update).not.toHaveBeenCalled();
  });

  it("sem atendimento resolvido, PULA (não manda, não carimba)", async () => {
    settingFindAll.mockResolvedValue([{ companyId: 1, value: configLigada }]);
    const os = osFake();
    osFindAll.mockResolvedValue([os]);
    resolver.mockResolvedValue({ motivo: "sem_atendimento" });

    await EnviarFollowupDaOsService();

    expect(enviar).not.toHaveBeenCalled();
    expect(os.update).not.toHaveBeenCalled();
  });

  it("canal sem template (ex.: uazapi) PULA", async () => {
    settingFindAll.mockResolvedValue([{ companyId: 1, value: configLigada }]);
    const os = osFake();
    osFindAll.mockResolvedValue([os]);
    showTicket.mockResolvedValue({ id: 10, whatsapp: { channel: "uazapi" } });

    await EnviarFollowupDaOsService();

    expect(enviar).not.toHaveBeenCalled();
    expect(os.update).not.toHaveBeenCalled();
  });

  it("falha no envio de uma O.S. não derruba o job (não carimba)", async () => {
    settingFindAll.mockResolvedValue([{ companyId: 1, value: configLigada }]);
    const os = osFake();
    osFindAll.mockResolvedValue([os]);
    enviar.mockRejectedValue(new Error("132001 pendente"));

    await expect(EnviarFollowupDaOsService()).resolves.toBeUndefined();
    expect(os.update).not.toHaveBeenCalled();
  });
});
