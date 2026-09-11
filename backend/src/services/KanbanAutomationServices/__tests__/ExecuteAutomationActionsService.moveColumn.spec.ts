/*
 * A ação "Mover para coluna" da automação do Kanban.
 *
 * Ela era uma CÓPIA da troca de coluna: lia as colunas do quadro, apagava as
 * outras tags e criava a de destino na mão. Fazia o card mudar de lugar e mais
 * nada — sem linha do tempo, sem carimbar o `pipelineId`, sem o aviso de
 * entrada no Suporte e sem a devolução para a fila que a coluna Suporte passou
 * a fazer em 2026-09-02.
 *
 * O sintoma medido no dia: das 7 entradas na coluna Suporte depois daquele
 * deploy, 6 viraram `pending` e UMA ficou `open` — a única movida por
 * automação. O card aparecia na coluna e não na aba Suporte de Atendimentos, e
 * não havia erro em lugar nenhum. É a divergência que o comentário do
 * SetTicketKanbanColumnService já prometia evitar.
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


jest.mock("../../TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SetTicketKanbanColumnService from "../../TicketServices/SetTicketKanbanColumnService";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(ShowTicketService).mockResolvedValue({
    id: 60986,
    status: "open",
    companyId: 21,
    update: jest.fn(),
    whatsapp: { channel: "official" },
    contact: { name: "carlos" }
  });
});

describe("move_column usa a implementacao UNICA de trocar de coluna", () => {
  it("chama o SetTicketKanbanColumnService com a coluna de destino", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "move_column", targetTagId: 208 }],
      60986,
      21
    );

    expect(mock(SetTicketKanbanColumnService)).toHaveBeenCalledTimes(1);
    expect(mock(SetTicketKanbanColumnService).mock.calls[0][0]).toMatchObject({
      ticketId: 60986,
      tagId: 208,
      companyId: 21
    });
  });

  it("NAO escreve TicketTag na mao", async () => {
    // A garantia de verdade: se alguem reintroduzir a copia, este teste cai.
    await ExecuteAutomationActionsService(
      [{ type: "move_column", targetTagId: 208 }],
      60986,
      21
    );

    expect(mock(TicketTag.create)).not.toHaveBeenCalled();
    expect(mock(TicketTag.destroy)).not.toHaveBeenCalled();
  });

  it("targetTagId em STRING vira numero", async () => {
    // O builder grava o que o <Select> devolver, e la e string.
    await ExecuteAutomationActionsService(
      [{ type: "move_column", targetTagId: "208" }],
      60986,
      21
    );

    expect(mock(SetTicketKanbanColumnService).mock.calls[0][0].tagId).toBe(208);
  });

  it("sem targetTagId nao move nada", async () => {
    await ExecuteAutomationActionsService([{ type: "move_column" }], 60986, 21);

    expect(mock(SetTicketKanbanColumnService)).not.toHaveBeenCalled();
  });
});
