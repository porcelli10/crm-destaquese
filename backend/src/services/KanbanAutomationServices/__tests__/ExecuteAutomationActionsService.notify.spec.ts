/*
 * A ação "Avisar no painel" da automação do Kanban.
 *
 * Ela existe porque o popup só existia de CARONA no `assign_user`: para ser
 * avisado era preciso aceitar junto a troca de dono, a ida do card para a aba
 * Equipe daquela pessoa e o `ticket.assigned` que PAUSA o agente de IA. São
 * coisas diferentes, e o teste que garante isso é o "não atribui nada" —
 * nenhum dos três efeitos dá erro se voltar por engano.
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

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import AvisarNoPainelService from "../../TicketServices/AvisarNoPainelService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

beforeEach(() => {
  mock(ShowTicketService).mockResolvedValue({
    id: 42,
    status: "pending",
    companyId: EMPRESA,
    whatsapp: { channel: "official" },
    contact: { name: "João" }
  });
});

describe("ExecuteAutomationActionsService — notify", () => {
  it("avisa os escolhidos, com a coluna e a automação de origem", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52, 54] }],
      42,
      EMPRESA,
      { automacao: "Varejo", coluna: "Varejo", actionUserId: 52 }
    );

    expect(AvisarNoPainelService).toHaveBeenCalledWith({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52, 54],
      mensagem: null,
      coluna: "Varejo",
      automacao: "Varejo",
      // A faixa é o padrão: só a ação que PEDE vira diálogo no meio da tela.
      central: false,
      // O prazo só existe quando quem disparou foi o gatilho de tempo.
      prazo: null,
      actionUserId: 52
    });
  });

  /*
   * O teste que separa esta ação da vizinha. Se um dia alguém "aproveitar" o
   * `assign_user` para mandar o aviso, o card volta a trocar de dono e o
   * agente de IA volta a ser pausado — sem nada na tela dizendo por quê.
   */
  it("NÃO atribui o atendimento a ninguém", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52] }],
      42,
      EMPRESA,
      { automacao: "Varejo" }
    );

    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  it("o texto da ação vai como mensagem", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52], body: "Responder em 5 min" }],
      42,
      EMPRESA,
      {}
    );

    expect(mock(AvisarNoPainelService).mock.calls[0][0].mensagem).toBe(
      "Responder em 5 min"
    );
  });

  /* `userId` sozinho é o formato que se escreve à mão copiando a ação vizinha. */
  it("aceita userId sozinho, além da lista", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userId: 55 }],
      42,
      EMPRESA,
      {}
    );

    expect(mock(AvisarNoPainelService).mock.calls[0][0].userIds).toEqual([55]);
  });

  it("sem ninguém escolhido, ainda chama o serviço — é ele que registra o motivo", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify" }],
      42,
      EMPRESA,
      {}
    );

    // Engolir aqui devolveria o silêncio que a coluna Varejo já teve: ação
    // montada pela metade, nada acontecendo, e nenhum rastro de por quê.
    expect(mock(AvisarNoPainelService).mock.calls[0][0].userIds).toEqual([]);
  });

  /* Best-effort: a fila de ações não pode parar porque um aviso falhou. */
  it("uma falha no aviso não derruba a ação seguinte", async () => {
    mock(AvisarNoPainelService).mockRejectedValueOnce(new Error("socket fora"));

    await ExecuteAutomationActionsService(
      [
        { type: "notify", userIds: [52] },
        { type: "assign_user", userId: 54 }
      ],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).toHaveBeenCalled();
  });

  /*
   * O alerta no meio da tela (2026-09-25). É escolha de QUEM CONFIGURA a
   * ação, e não do gatilho: um aviso de entrada na coluna pode ser tão urgente
   * quanto um prazo estourado, e o contrário também.
   */
  it("pede o alerta central quando a ação marca `central`", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52], central: true }],
      42,
      EMPRESA,
      { automacao: "SLA", coluna: "Orçamento" }
    );

    expect(mock(AvisarNoPainelService).mock.calls[0][0].central).toBe(true);
  });

  it("`central` só vale dito com todas as letras", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52], central: "sim" }],
      42,
      EMPRESA,
      {}
    );

    expect(mock(AvisarNoPainelService).mock.calls[0][0].central).toBe(false);
  });

  /*
   * O prazo vem de QUEM MEDIU — só o gatilho de tempo sabe qual prazo venceu.
   * É ele que faz o alerta dizer "há 2 horas em Orçamento" em vez de só
   * "card parado".
   */
  it("repassa o prazo estourado que o gatilho de tempo informou", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "notify", userIds: [52] }],
      42,
      EMPRESA,
      { automacao: "SLA", coluna: "Orçamento", prazo: "2 horas" }
    );

    expect(mock(AvisarNoPainelService).mock.calls[0][0].prazo).toBe("2 horas");
  });
});
