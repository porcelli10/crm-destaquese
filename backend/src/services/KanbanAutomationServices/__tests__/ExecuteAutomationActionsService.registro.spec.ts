/*
 * O que a execução REGISTRA.
 *
 * Até 2026-08-31 as automações não deixavam rastro nenhum — só o log do
 * container, que some. O que estes testes protegem é a fidelidade do registro:
 * um registro que diz "sucesso" para uma automação que falhou pela metade é
 * pior do que não ter registro, porque manda quem investiga para o lugar
 * errado com confiança.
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
  default: jest.fn(async () => ({ despachado: true }))
}));
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../RegistrarExecucaoService", () => ({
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
import RegistrarExecucaoService from "../RegistrarExecucaoService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;
const registro = () => mock(RegistrarExecucaoService).mock.calls[0][0];

beforeEach(() => {
  mock(ShowTicketService).mockResolvedValue({
    id: 42,
    status: "pending",
    companyId: EMPRESA,
    whatsapp: { channel: "official" },
    contact: { name: "João" }
  });
  mock(ControlarAgenteDeIaService).mockResolvedValue({ despachado: true });
});

describe("ExecuteAutomationActionsService — registro de execução", () => {
  it("registra uma linha com os ids, os nomes e o gatilho", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }],
      42,
      EMPRESA,
      {
        automacao: "Pausar IA",
        coluna: "Pausar IA",
        automationId: 9,
        tagId: 207,
        event: "on_enter"
      }
    );

    expect(registro()).toMatchObject({
      ticketId: 42,
      companyId: EMPRESA,
      automationId: 9,
      tagId: 207,
      automationName: "Pausar IA",
      columnName: "Pausar IA",
      event: "on_enter"
    });
    expect(registro().acoes).toEqual([{ type: "agent_pause", ok: true }]);
  });

  /*
   * O caso que faz o `parcial` existir: a ação que falha NÃO interrompe as
   * seguintes, e o registro tem de mostrar as duas coisas.
   */
  it("uma ação que falha entra como falha, e a seguinte continua rodando", async () => {
    mock(ControlarAgenteDeIaService).mockRejectedValueOnce(
      new Error("rede fora")
    );

    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }, { type: "assign_user", userId: 54 }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes).toEqual([
      { type: "agent_pause", ok: false, motivo: "rede fora" },
      { type: "assign_user", ok: true }
    ]);
    // A ação seguinte rodou de verdade.
    expect(UpdateTicketService).toHaveBeenCalled();
  });

  /*
   * O serviço devolve `despachado: false` sem lançar — "não alcancei agente
   * nenhum". Contar isso como sucesso faria a gaveta dizer que a pausa rodou.
   */
  it("ação que não lança mas não fez nada entra como falha, com o motivo", async () => {
    mock(ControlarAgenteDeIaService).mockResolvedValue({
      despachado: false,
      motivo: "nenhum agente configurado nesta conexão"
    });

    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes).toEqual([
      {
        type: "agent_pause",
        ok: false,
        motivo: "nenhum agente configurado nesta conexão"
      }
    ]);
  });

  /*
   * Ação que o CRM ainda não implementa foi MONTADA por alguém e não fez nada.
   * Contar como OK diria "rodou" para um passo que nunca existiu.
   */
  it("ação não implementada não conta como sucesso", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "creative" }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes).toEqual([
      { type: "creative", ok: false, motivo: "ação ainda não implementada" }
    ]);
  });

  it("lista de ações vazia não chega a registrar nada", async () => {
    await ExecuteAutomationActionsService([], 42, EMPRESA, {});
    expect(RegistrarExecucaoService).not.toHaveBeenCalled();
  });

  /* O motivo é cortado: um erro de rede pode trazer um HTML inteiro junto. */
  it("corta o motivo em 500 caracteres", async () => {
    mock(ControlarAgenteDeIaService).mockRejectedValueOnce(
      new Error("x".repeat(900))
    );

    await ExecuteAutomationActionsService(
      [{ type: "agent_pause" }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes[0].motivo).toHaveLength(500);
  });
});
