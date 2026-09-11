/*
 * A ação "Vincular Responsável" da automação do Kanban.
 *
 * Ela existia e fazia `ticket.update({ userId })` cru — o que atribuía o dono
 * no banco e não fazia mais nada: o ticket ficava em `pending` (aba FixIA, não
 * na Equipe de quem recebeu), o agente de IA NÃO era pausado e a linha do
 * tempo não registrava nada. Nenhum desses três defeitos dá erro em lugar
 * nenhum, e é por isso que eles têm teste.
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
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
/*
 * Mockado pelo mesmo motivo dos outros: ele fala com o socket, e o socket puxa
 * a configuracao de JWT, que nao existe no ambiente de teste. Sem isto a suite
 * inteira nao CARREGA — nao e um teste que falha, e o arquivo que nao abre.
 */
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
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

const mock = (fn: any) => fn as jest.Mock;

const ticketComStatus = (status: string) => ({
  id: 42,
  status,
  companyId: 21,
  update: jest.fn(),
  whatsapp: { channel: "official" },
  contact: { name: "João" }
});

describe("ExecuteAutomationActionsService — assign_user", () => {
  beforeEach(() => {
    mock(ShowTicketService).mockResolvedValue(ticketComStatus("pending"));
    mock(UpdateTicketService).mockResolvedValue({});
  });

  /*
   * O ponto da correção: sem o `status: "open"` o atendimento fica em FixIA
   * com o nome da pessoa pendurado e NÃO aparece na aba Equipe dela — na
   * prática ela é marcada, não chamada.
   */
  it("promove pending -> open e vincula o atendente", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21
    );

    expect(UpdateTicketService).toHaveBeenCalledTimes(1);
    expect(mock(UpdateTicketService).mock.calls[0][0]).toMatchObject({
      ticketData: { userId: 54, status: "open" },
      ticketId: 42,
      companyId: 21,
      actionOrigin: "system"
    });
  });

  it("não usa mais o update cru do ticket", async () => {
    const ticket = ticketComStatus("pending");
    mock(ShowTicketService).mockResolvedValue(ticket);

    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21
    );

    expect(ticket.update).not.toHaveBeenCalled();
  });

  it("atendimento já aberto troca de dono sem mexer no status", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketComStatus("open"));

    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21
    );

    const { ticketData } = mock(UpdateTicketService).mock.calls[0][0];
    expect(ticketData.userId).toBe(54);
    expect(ticketData.status).toBeUndefined();
  });

  /*
   * Automação de coluna ressuscitando atendimento encerrado é surpresa cara:
   * o card volta para a fila de alguém sem ninguém ter pedido.
   */
  it("atendimento encerrado NÃO é reaberto", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketComStatus("closed"));

    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21
    );

    expect(mock(UpdateTicketService).mock.calls[0][0].ticketData.status).toBeUndefined();
  });

  it("o aviso nasce ligado e leva o nome da automação", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21,
      { automacao: "Varejo → Karine" }
    );

    expect(mock(UpdateTicketService).mock.calls[0][0].avisoDeAtribuicao).toEqual({
      ativo: true,
      automacao: "Varejo → Karine"
    });
  });

  it("notify: false silencia o popup daquela automação", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54, notify: false }],
      42,
      21
    );

    expect(
      mock(UpdateTicketService).mock.calls[0][0].avisoDeAtribuicao.ativo
    ).toBe(false);
  });

  it("ação sem responsável escolhido não faz nada", async () => {
    await ExecuteAutomationActionsService([{ type: "assign_user" }], 42, 21);

    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  /*
   * As ações rodam em ordem e as seguintes leem o ticket. Sem recarregar, uma
   * mensagem logo abaixo sairia com o estado anterior.
   */
  it("recarrega o ticket depois de atribuir", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "assign_user", userId: 54 }],
      42,
      21
    );

    // uma no início do serviço, outra depois da atribuição
    expect(ShowTicketService).toHaveBeenCalledTimes(2);
  });
});
