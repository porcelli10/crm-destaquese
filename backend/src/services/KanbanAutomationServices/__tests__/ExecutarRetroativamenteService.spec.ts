jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn()
}));
jest.mock("../ExecuteAutomationActionsService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ExecutarRetroativamenteService, {
  alcanceRetroativo,
  cardsDaColuna,
  EVENTO_RETROATIVO,
  TETO_RETROATIVO
} from "../ExecutarRetroativamenteService";
import KanbanAutomation from "../../../models/KanbanAutomation";
import Tag from "../../../models/Tag";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import { pipelinePadrao } from "../../PipelineServices/ResolverPipelineService";
import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;
const COLUNA = 250;

const automacao = (extra: any = {}) => ({
  id: 7,
  companyId: EMPRESA,
  tagId: COLUNA,
  pipelineId: null,
  name: "Aparelhos",
  tag: { id: COLUNA, name: "Aparelhos" },
  triggers: JSON.stringify([{ type: "on_enter" }]),
  actions: JSON.stringify([{ type: "template", templateName: "x" }]),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(KanbanAutomation.findOne).mockResolvedValue(automacao());
  mock(TicketTag.findAll).mockResolvedValue([
    { ticketId: 1 },
    { ticketId: 2 },
    { ticketId: 3 }
  ]);
  mock(Ticket.findAll).mockResolvedValue([
    { id: 1, status: "open" },
    { id: 2, status: "pending" },
    { id: 3, status: "closed" }
  ]);
  mock(Tag.findAll).mockResolvedValue([]);
  mock(pipelinePadrao).mockResolvedValue({ id: 1 });
  mock(ExecuteAutomationActionsService).mockResolvedValue(undefined);
});

describe("cardsDaColuna", () => {
  /*
   * A coluna padrão da IBTECH tem 5.502 fechados: rodar template neles seria
   * uma campanha para conversas encerradas meses atrás.
   */
  it("só open e pending; o encerrado fica de fora e é contado", async () => {
    const r = await cardsDaColuna(EMPRESA, COLUNA, null);

    expect(r.ids).toEqual([1, 2]);
    expect(r.encerrados).toBe(1);
  });

  it("o companyId entra na busca dos tickets, e grupo fica de fora", async () => {
    await cardsDaColuna(EMPRESA, COLUNA, null);

    const where = mock(Ticket.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
    expect(where.isGroup).toBeDefined();
  });

  it("raia sem funil não consulta nada", async () => {
    const r = await cardsDaColuna(EMPRESA, null, null);

    expect(r).toEqual({ ids: [], encerrados: 0 });
    expect(Ticket.findAll).not.toHaveBeenCalled();
  });

  it("na raia, é quem está no funil e SEM nenhuma coluna de Kanban", async () => {
    mock(Ticket.findAll)
      // 1ª chamada: os tickets do funil
      .mockResolvedValueOnce([{ id: 10 }, { id: 11 }, { id: 12 }])
      // 2ª chamada: os candidatos com status
      .mockResolvedValueOnce([
        { id: 10, status: "open" },
        { id: 12, status: "pending" }
      ]);
    mock(Tag.findAll).mockResolvedValue([{ id: COLUNA }]);
    mock(TicketTag.findAll).mockResolvedValue([{ ticketId: 11 }]);

    const r = await cardsDaColuna(EMPRESA, null, 1);

    // O 11 tem coluna, então não está na raia.
    const segunda = mock(Ticket.findAll).mock.calls[1][0].where;
    expect(segunda.id).toBeDefined();
    expect(r.ids).toEqual([10, 12]);
  });
});

describe("alcanceRetroativo", () => {
  it("aplica o teto e diz quantos ficaram acima dele", async () => {
    const muitos = Array.from({ length: 600 }, (_, i) => ({ ticketId: i + 1 }));
    mock(TicketTag.findAll).mockResolvedValue(muitos);
    mock(Ticket.findAll).mockResolvedValue(
      muitos.map(m => ({ id: m.ticketId, status: "open" }))
    );

    const a = await alcanceRetroativo(EMPRESA, COLUNA, null);

    expect(a.elegiveis).toBe(TETO_RETROATIVO);
    expect(a.acimaDoTeto).toBe(100);
  });
});

describe("ExecutarRetroativamenteService", () => {
  it("roda o executor de sempre, em série, com o gatilho retroativo", async () => {
    const r = await ExecutarRetroativamenteService({
      automationId: 7,
      companyId: EMPRESA,
      actionUserId: 55
    });

    expect(r).toEqual({
      elegiveis: 2,
      encerrados: 1,
      acimaDoTeto: 0,
      executados: 2
    });
    expect(ExecuteAutomationActionsService).toHaveBeenCalledTimes(2);
    const [acoes, ticketId, empresa, origem] = mock(
      ExecuteAutomationActionsService
    ).mock.calls[0];
    expect(acoes).toEqual([{ type: "template", templateName: "x" }]);
    expect(ticketId).toBe(1);
    expect(empresa).toBe(EMPRESA);
    expect(origem).toMatchObject({
      automationId: 7,
      tagId: COLUNA,
      event: EVENTO_RETROATIVO,
      actionUserId: 55,
      coluna: "Aparelhos"
    });
  });

  it("a automação é procurada na empresa do token", async () => {
    mock(KanbanAutomation.findOne).mockResolvedValue(null);

    const erro: any = await ExecutarRetroativamenteService({
      automationId: 7,
      companyId: 99
    }).catch(e => e);

    expect(erro.statusCode).toBe(404);
    expect(mock(KanbanAutomation.findOne).mock.calls[0][0].where).toEqual({
      id: 7,
      companyId: 99
    });
    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  it("automação sem o gatilho de entrada é recusada", async () => {
    mock(KanbanAutomation.findOne).mockResolvedValue(
      automacao({ triggers: JSON.stringify([{ type: "on_leave" }]) })
    );

    const erro: any = await ExecutarRetroativamenteService({
      automationId: 7,
      companyId: EMPRESA
    }).catch(e => e);

    expect(erro.message).toBe("ERR_AUTOMATION_NOT_ON_ENTER");
    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  it("um card que falha não derruba os outros", async () => {
    mock(ExecuteAutomationActionsService)
      .mockRejectedValueOnce(new Error("meta fora"))
      .mockResolvedValueOnce(undefined);

    const r = await ExecutarRetroativamenteService({
      automationId: 7,
      companyId: EMPRESA
    });

    expect(ExecuteAutomationActionsService).toHaveBeenCalledTimes(2);
    expect(r.executados).toBe(1);
  });
});
