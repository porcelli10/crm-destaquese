/*
 * A ação "Disparar conversão (Meta)" (2026-10-14): a fiação entre a ação da
 * automação e o `DispararEventoMetaService`, e o que a gaveta de execuções
 * recebe — ação que não mandou nada é FALHA, nunca "rodou".
 */
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// Os imports abaixo puxam `config/auth`, que LANÇA sem JWT_SECRET. Sem os
// mocks a suíte nem CARREGA — não é um teste que falha, é o arquivo que não
// abre.
jest.mock("../../TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../IaSolutionServices/SendTemplateMessageIaSolution", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/SendTemplateMessageOfficial", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../ServiceOrderServices/CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Schedule", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));
jest.mock("../../MetaAdsServices/DispararEventoMetaService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RegistrarExecucaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import DispararEventoMetaService from "../../MetaAdsServices/DispararEventoMetaService";
import RegistrarExecucaoService from "../RegistrarExecucaoService";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 9;
const registro = () => mock(RegistrarExecucaoService).mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  mock(ShowTicketService).mockResolvedValue({ id: 42, companyId: EMPRESA, contact: {}, whatsapp: {} });
});

describe("ExecuteAutomationActionsService — meta_event", () => {
  it("repassa evento, pixels, valor e a automação ao serviço", async () => {
    mock(DispararEventoMetaService).mockResolvedValue({ enviado: true, detalhes: [] });

    await ExecuteAutomationActionsService(
      [{ type: "meta_event", eventName: "LeadSubmitted", configIds: [3, 4], value: "50", currency: "BRL" }],
      42,
      EMPRESA,
      { automationId: 12, tagId: 7 }
    );

    expect(DispararEventoMetaService).toHaveBeenCalledWith({
      ticketId: 42,
      companyId: EMPRESA,
      eventName: "LeadSubmitted",
      configIds: [3, 4],
      value: "50",
      currency: "BRL",
      automationId: 12
    });
    expect(registro().acoes).toEqual([{ type: "meta_event", ok: true }]);
  });

  it("quando a Meta não recebeu, a ação é falha e o motivo vai para a gaveta", async () => {
    mock(DispararEventoMetaService).mockResolvedValue({
      enviado: false,
      motivo: "o atendimento não veio de anúncio",
      detalhes: []
    });

    await ExecuteAutomationActionsService(
      [{ type: "meta_event", eventName: "Purchase" }],
      42,
      EMPRESA,
      { automationId: 12 }
    );

    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[0].motivo).toContain("não veio de anúncio");
  });

  it("configIds ausente vira lista vazia (primeiro pixel ativo)", async () => {
    mock(DispararEventoMetaService).mockResolvedValue({ enviado: true, detalhes: [] });
    await ExecuteAutomationActionsService([{ type: "meta_event", eventName: "Purchase" }], 42, EMPRESA, {});
    expect(mock(DispararEventoMetaService).mock.calls[0][0].configIds).toEqual([]);
  });
});
