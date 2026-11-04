/*
 * A fiação do gatilho "Mensagem Recebida".
 *
 * A execução das ações e o registro são do `RunEnterAutomationsService` (já
 * testado em outro lugar). O que estes testes protegem é o que é PRÓPRIO deste
 * serviço, e tudo falha em silêncio: o gatilho que não dispara não dá erro, e
 * o que roda em toda mensagem sem o cache sobrecarrega o banco.
 */
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() }
}));

import RunMessageReceivedAutomationsService, {
  invalidarCacheDeMensagemRecebida,
  EVENTO_MENSAGEM
} from "../RunMessageReceivedAutomationsService";
import KanbanAutomation from "../../../models/KanbanAutomation";
import TicketTag from "../../../models/TicketTag";
import RunEnterAutomationsService from "../RunEnterAutomationsService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 7;

const auto = (over: any = {}) => ({
  id: 1,
  tagId: 10,
  triggers: JSON.stringify([{ type: "message_received" }]),
  actions: JSON.stringify([{ type: "notify" }]),
  trigger: null,
  action: null,
  config: null,
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(RunEnterAutomationsService).mockResolvedValue(undefined);
  // O cache é estado de módulo; zera entre os testes.
  invalidarCacheDeMensagemRecebida(EMPRESA);
});

describe("RunMessageReceivedAutomationsService", () => {
  it("dispara a automação da coluna em que o card está, com o evento certo", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([auto({ tagId: 10 })]);
    mock(TicketTag.findAll).mockResolvedValue([{ tagId: 10 }]);

    await RunMessageReceivedAutomationsService(55, EMPRESA);

    expect(RunEnterAutomationsService).toHaveBeenCalledTimes(1);
    expect(RunEnterAutomationsService).toHaveBeenCalledWith({
      ticketId: 55,
      tagId: 10,
      companyId: EMPRESA,
      event: EVENTO_MENSAGEM
    });
  });

  it("não dispara quando o card não está na coluna da automação", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([auto({ tagId: 10 })]);
    mock(TicketTag.findAll).mockResolvedValue([]); // card não está na tag 10

    await RunMessageReceivedAutomationsService(55, EMPRESA);

    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("sem automação de mensagem recebida, nem consulta o TicketTag", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      auto({ tagId: 10, triggers: JSON.stringify([{ type: "on_enter" }]) })
    ]);

    await RunMessageReceivedAutomationsService(55, EMPRESA);

    expect(TicketTag.findAll).not.toHaveBeenCalled();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("cacheia por empresa: a 2ª mensagem não reconsulta as automações", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([auto({ tagId: 10 })]);
    mock(TicketTag.findAll).mockResolvedValue([{ tagId: 10 }]);

    await RunMessageReceivedAutomationsService(55, EMPRESA);
    await RunMessageReceivedAutomationsService(56, EMPRESA);

    expect(KanbanAutomation.findAll).toHaveBeenCalledTimes(1);
    expect(RunEnterAutomationsService).toHaveBeenCalledTimes(2);
  });

  it("invalidar o cache força reconsulta (automação recém-criada passa a valer)", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([auto({ tagId: 10 })]);
    mock(TicketTag.findAll).mockResolvedValue([{ tagId: 10 }]);

    await RunMessageReceivedAutomationsService(55, EMPRESA);
    invalidarCacheDeMensagemRecebida(EMPRESA);
    await RunMessageReceivedAutomationsService(55, EMPRESA);

    expect(KanbanAutomation.findAll).toHaveBeenCalledTimes(2);
  });

  it("não lança quando a consulta falha (best-effort)", async () => {
    mock(KanbanAutomation.findAll).mockRejectedValue(new Error("banco fora"));

    await expect(
      RunMessageReceivedAutomationsService(55, EMPRESA)
    ).resolves.toBeUndefined();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("dedupe de colunas: duas automações na mesma coluna rodam uma vez só", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      auto({ id: 1, tagId: 10 }),
      auto({ id: 2, tagId: 10 })
    ]);
    mock(TicketTag.findAll).mockResolvedValue([{ tagId: 10 }]);

    await RunMessageReceivedAutomationsService(55, EMPRESA);

    // Uma chamada por COLUNA — o RunEnter roda as duas automações da coluna.
    expect(RunEnterAutomationsService).toHaveBeenCalledTimes(1);
  });
});
