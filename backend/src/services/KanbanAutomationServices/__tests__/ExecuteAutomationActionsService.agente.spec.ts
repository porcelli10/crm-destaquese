/*
 * As ações "Pausar / Retomar o agente de IA" da automação do Kanban.
 *
 * Até aqui a única forma de calar o robô era ACEITAR o atendimento (que dispara
 * `ticket.accepted`), ou seja, pagar junto a troca de dono e a ida do card para
 * a aba Equipe. Alguns clientes já improvisavam: a Tupã tem uma coluna chamada
 * "Pausar IA" que, até 2026-08-31, não fazia nada.
 *
 * O teste que separa esta ação da de atribuir é o "não atribui nada": se um dia
 * alguém a implementar por cima do `assign_user`, o card volta a trocar de dono
 * e o atendimento vai para a aba de outra pessoa — sem nada dizendo por quê.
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
jest.mock("../../TicketServices/ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ enviados: 1 }))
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

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import ControlarAgenteDeIaService from "../../TicketServices/ControlarAgenteDeIaService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 18;

beforeEach(() => {
  mock(ShowTicketService).mockResolvedValue({
    id: 42,
    status: "pending",
    companyId: EMPRESA,
    whatsapp: { channel: "official" },
    contact: { name: "João" }
  });
  mock(ControlarAgenteDeIaService).mockResolvedValue({ enviados: 1 });
});

describe("ExecuteAutomationActionsService — agente de IA", () => {
  it("agent_pause manda PAUSAR, com a coluna e a automação de origem", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }],
      42,
      EMPRESA,
      { automacao: "Pausar IA", coluna: "Pausar IA" }
    );

    expect(ControlarAgenteDeIaService).toHaveBeenCalledWith({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar",
      automacao: "Pausar IA",
      coluna: "Pausar IA"
    });
  });

  it("agent_resume manda RETOMAR", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "agent_resume" }],
      42,
      EMPRESA,
      {}
    );

    expect(mock(ControlarAgenteDeIaService).mock.calls[0][0].acao).toBe(
      "retomar"
    );
  });

  it("agent_followup manda INICIAR O FOLLOW-UP, com a coluna de origem", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "agent_followup" }],
      42,
      EMPRESA,
      { automacao: "Sumiu", coluna: "Follow-up" }
    );

    expect(ControlarAgenteDeIaService).toHaveBeenCalledWith({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "followup",
      automacao: "Sumiu",
      coluna: "Follow-up"
    });
  });

  /*
   * O ponto: pausar é SÓ pausar. Nada de trocar dono, status ou aba — para isso
   * existe "Vincular Responsável", que de quebra pausa o agente por tabela.
   */
  it("NÃO atribui nem mexe no atendimento", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  /*
   * Sem agente alcançado o card se move e o robô continua respondendo — o pior
   * desfecho para quem montou uma coluna chamada "Pausar IA". A ação segue
   * (best-effort), mas o serviço devolve o motivo e ele vira WARN.
   */
  it("não derruba a fila quando nenhum agente é alcançado", async () => {
    mock(ControlarAgenteDeIaService).mockResolvedValue({
      enviados: 0,
      motivo: "nenhum agente configurado nesta conexão"
    });

    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }, { type: "assign_user", userId: 54 }],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).toHaveBeenCalled();
  });

  it("uma exceção no serviço não derruba a ação seguinte", async () => {
    mock(ControlarAgenteDeIaService).mockRejectedValueOnce(
      new Error("rede fora")
    );

    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }, { type: "assign_user", userId: 54 }],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).toHaveBeenCalled();
  });
});
