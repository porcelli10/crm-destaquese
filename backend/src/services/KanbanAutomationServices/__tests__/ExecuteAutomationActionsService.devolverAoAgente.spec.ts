/*
 * "Devolver ao agente" e o aviso ao responsável (2026-10-30): o gatilho
 * "Cliente sem resposta da equipe" avisa quem está com o atendimento e, se
 * ninguém responder, devolve ao agente — com o motivo e a coluna, que fazem a
 * venda ficar com quem orçou e o agente saber o preço passado.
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
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { update: jest.fn(async () => [1]) } }));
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
jest.mock("../RegistrarExecucaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import AvisarNoPainelService from "../../TicketServices/AvisarNoPainelService";
import EmitTicketUpdate from "../../TicketServices/EmitTicketUpdate";
import RegistrarExecucaoService from "../RegistrarExecucaoService";
import Ticket from "../../../models/Ticket";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 9;
const registro = () => mock(RegistrarExecucaoService).mock.calls[0][0];

const ticket = (extra: any = {}) => ({
  id: 216721,
  status: "open",
  userId: 42,
  unreadMessages: 3,
  companyId: EMPRESA,
  contact: { id: 1, number: "5592981701763", name: "Cleresthon" },
  ...extra
});

const origem = {
  automacao: "Cliente sem resposta 10 min",
  coluna: "3 - AGUARDANDO CLIENTE",
  prazo: "10 min",
  automationId: 1,
  tagId: 612,
  event: "client_waiting"
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(ShowTicketService).mockResolvedValue(ticket());
  mock(UpdateTicketService).mockResolvedValue({ ticket: { ...ticket(), status: "pending", userId: null } });
});

describe("return_to_agent", () => {
  it("devolve para a fila com o motivo e a coluna, como sistema", async () => {
    await ExecuteAutomationActionsService([{ type: "return_to_agent" }], 216721, EMPRESA, origem);

    expect(UpdateTicketService).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketData: { status: "pending", userId: null },
        actionOrigin: "system",
        actionUserId: null,
        devolucaoAoAgente: { motivo: "cliente_sem_resposta", coluna: "3 - AGUARDANDO CLIENTE" }
      })
    );
    expect(registro().acoes).toEqual([{ type: "return_to_agent", ok: true }]);
  });

  it("restaura o contador de não lidas que o UpdateTicketService zera", async () => {
    await ExecuteAutomationActionsService([{ type: "return_to_agent" }], 216721, EMPRESA, origem);

    expect(Ticket.update).toHaveBeenCalledWith(
      { unreadMessages: 3 },
      expect.objectContaining({ where: { id: 216721, companyId: EMPRESA }, silent: true })
    );
    expect(EmitTicketUpdate).toHaveBeenCalled();
  });

  it("atendimento que não está com a equipe não é tocado — e a gaveta diz por quê", async () => {
    mock(ShowTicketService).mockResolvedValue(ticket({ status: "pending", userId: null }));

    await ExecuteAutomationActionsService([{ type: "return_to_agent" }], 216721, EMPRESA, origem);

    expect(UpdateTicketService).not.toHaveBeenCalled();
    expect(registro().acoes[0].ok).toBe(false);
  });

  it("devolução que não aconteceu vira falha, não sucesso", async () => {
    mock(UpdateTicketService).mockResolvedValue(undefined);

    await ExecuteAutomationActionsService([{ type: "return_to_agent" }], 216721, EMPRESA, origem);

    expect(registro().acoes[0].ok).toBe(false);
  });
});

describe("notify para o responsável", () => {
  it("avisa quem está com o atendimento, com o texto da espera do cliente", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", paraResponsavel: true, central: true }],
      216721,
      EMPRESA,
      origem
    );

    const chamada = mock(AvisarNoPainelService).mock.calls[0][0];
    expect(chamada.userIds).toEqual([42]);
    expect(chamada.mensagem).toMatch(/sem resposta da equipe há 10 min/);
    expect(chamada.prazo).toBeNull();
    expect(chamada.central).toBe(true);
  });

  it("sem responsável, só os escolhidos", async () => {
    mock(ShowTicketService).mockResolvedValue(ticket({ userId: null }));

    await ExecuteAutomationActionsService(
      [{ type: "notify", paraResponsavel: true, userIds: [7] }],
      216721,
      EMPRESA,
      { ...origem, event: "on_enter" }
    );

    const chamada = mock(AvisarNoPainelService).mock.calls[0][0];
    expect(chamada.userIds).toEqual([7]);
    expect(chamada.mensagem).toBeNull();
  });
});
