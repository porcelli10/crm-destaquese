/*
 * A ação "Criar ordem de serviço" da automação do Kanban (2026-09-11): o card
 * entra em Agendado e a O.S. nasce amarrada ao atendimento, sem ninguém abrir
 * o modal. As regras (uma por atendimento em andamento, a ficha preenchendo a
 * O.S.) estão no serviço e no spec dele; aqui é a fiação na fila de ações.
 */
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

jest.mock("../../ServiceOrderServices/CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ criada: true, serviceOrderId: 77, numero: 12 }))
}));
jest.mock("../RegistrarExecucaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import CriarOsPelaAutomacaoService from "../../ServiceOrderServices/CriarOsPelaAutomacaoService";
import RegistrarExecucaoService from "../RegistrarExecucaoService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;
const registro = () => mock(RegistrarExecucaoService).mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  mock(ShowTicketService).mockResolvedValue({
    id: 42,
    contactId: 9,
    status: "pending",
    companyId: EMPRESA,
    whatsapp: { channel: "official" },
    contact: { name: "João" }
  });
  mock(CriarOsPelaAutomacaoService).mockResolvedValue({
    criada: true,
    serviceOrderId: 77,
    numero: 12
  });
});

describe("ExecuteAutomationActionsService — create_service_order", () => {
  it("abre a O.S. no atendimento, com o status e o texto da ação", async () => {
    await ExecuteAutomationActionsService(
      [
        {
          type: "create_service_order",
          status: "avaliacao",
          reportedIssue: "Agendado pelo Kanban"
        }
      ],
      42,
      EMPRESA,
      { automacao: "Agendado", coluna: "Agendado", automationId: 3, tagId: 250 }
    );

    expect(CriarOsPelaAutomacaoService).toHaveBeenCalledWith({
      ticketId: 42,
      contactId: 9,
      companyId: EMPRESA,
      status: "avaliacao",
      reportedIssue: "Agendado pelo Kanban",
      automacao: "Agendado"
    });
    expect(registro().acoes).toEqual([{ type: "create_service_order", ok: true }]);
  });

  /* `body` é o campo que a mão escreve copiando a ação vizinha. */
  it("aceita body no lugar de reportedIssue", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "create_service_order", body: "Troca de tela" }],
      42,
      EMPRESA,
      {}
    );
    expect(mock(CriarOsPelaAutomacaoService).mock.calls[0][0].reportedIssue).toBe(
      "Troca de tela"
    );
  });

  it("O.S. já em andamento vira falha COM o motivo na execução", async () => {
    // Não é sucesso: a ação foi montada e não abriu nada. Contar como OK faria
    // a gaveta dizer que abriu, e a pessoa procuraria uma segunda O.S.
    mock(CriarOsPelaAutomacaoService).mockResolvedValue({
      criada: false,
      numero: 3,
      motivo: "o atendimento já tem a O.S. nº 3 em andamento (orcamento)"
    });

    await ExecuteAutomationActionsService(
      [{ type: "create_service_order" }],
      42,
      EMPRESA,
      { automacao: "Agendado" }
    );

    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[0].motivo).toContain("nº 3");
  });

  it("NÃO mexe no atendimento: nem status, nem dono", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "create_service_order" }],
      42,
      EMPRESA,
      {}
    );
    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  /* Best-effort: a fila de ações não para porque a O.S. não abriu. */
  it("uma falha ao abrir a O.S. não derruba a ação seguinte", async () => {
    mock(CriarOsPelaAutomacaoService).mockRejectedValueOnce(new Error("banco fora"));

    await ExecuteAutomationActionsService(
      [
        { type: "create_service_order" },
        { type: "assign_user", userId: 54 }
      ],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).toHaveBeenCalled();
    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[1].ok).toBe(true);
  });
});
