/*
 * A ação "Enviar para o Suporte" da automação do Kanban (2026-11-12, IBTECH).
 */
// A acao create_service_order puxa CreateServiceOrderService, cujos imports
// arrastam config/auth — que LANCA sem JWT_SECRET. Sem este mock a suite nem
// CARREGA.
jest.mock("../../ServiceOrderServices/CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ criada: true, serviceOrderId: 1, numero: 1 }))
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// A acao move_column passou a usar a implementacao unica de trocar de coluna, e
// ela puxa `config/auth`, que LANCA sem JWT_SECRET. Sem este mock a suite nem
// CARREGA — nao e um teste que falha, e o arquivo que nao abre.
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

jest.mock("../../TicketServices/EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RegistrarExecucaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import EnviarParaSuporteService from "../../TicketServices/EnviarParaSuporteService";
import RegistrarExecucaoService from "../RegistrarExecucaoService";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 9;
const acoesRegistradas = () => mock(RegistrarExecucaoService).mock.calls.at(-1)[0].acoes;

beforeEach(() => {
  jest.clearAllMocks();
  mock(ShowTicketService).mockResolvedValue({
    id: 230530,
    status: "pending",
    companyId: EMPRESA,
    whatsapp: { channel: "official" },
    contact: { name: "Jaqueline" }
  });
  mock(EnviarParaSuporteService).mockResolvedValue({ tag: {}, entrou: true });
});

describe("ExecuteAutomationActionsService — send_to_support", () => {
  it("IBTECH \"3 - AGUARDANDO CLIENTE\": 3 dias sem interação manda pro Suporte pelo serviço único", async () => {
    await ExecuteAutomationActionsService([{ type: "send_to_support" }], 230530, EMPRESA, { automacao: "orcamento_sem_resposta" });

    expect(EnviarParaSuporteService).toHaveBeenCalledWith({ ticketId: 230530, companyId: EMPRESA, manterAceito: true });
    expect(acoesRegistradas()).toEqual([{ type: "send_to_support", ok: true }]);
  });

  it("atendimento aceito fica com a equipe e o registro diz por quê", async () => {
    mock(EnviarParaSuporteService).mockResolvedValue({ tag: {}, entrou: false, mantidoComAEquipe: true });

    await ExecuteAutomationActionsService([{ type: "send_to_support" }], 230530, EMPRESA, {});

    expect(acoesRegistradas()[0]).toMatchObject({ type: "send_to_support", ok: true, motivo: expect.stringContaining("aceito") });
  });

  it("falha do Suporte não derruba as ações seguintes e fica registrada", async () => {
    mock(EnviarParaSuporteService).mockRejectedValue(new Error("ERR_NO_TICKET_FOUND"));

    await ExecuteAutomationActionsService([{ type: "send_to_support" }, { type: "delay", minutes: 0 }], 230530, EMPRESA, {});

    const acoes = acoesRegistradas();
    expect(acoes[0]).toMatchObject({ type: "send_to_support", ok: false });
    expect(acoes).toHaveLength(2);
  });
});
