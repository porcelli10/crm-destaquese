jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../ExecutarRetroativamenteService", () => ({
  __esModule: true,
  executarNosCardsDaColuna: jest.fn()
}));

import RunRecurringAutomationsService from "../RunRecurringAutomationsService";
import KanbanAutomation from "../../../models/KanbanAutomation";
import { executarNosCardsDaColuna } from "../ExecutarRetroativamenteService";

const mock = (fn: any) => fn as jest.Mock;

const sabado = (hhmm: string) => Date.parse(`2026-09-19T${hhmm}:00-03:00`);

const automacao = (extra: any = {}): any => ({
  id: 7,
  companyId: 21,
  tagId: 250,
  active: true,
  name: "Lembrete de sábado",
  triggers: JSON.stringify([{ type: "recurring", weekdays: ["saturday"], time: "09:00" }]),
  actions: JSON.stringify([{ type: "template", templateName: "x" }]),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);
  mock(executarNosCardsDaColuna).mockResolvedValue({
    elegiveis: 3,
    encerrados: 0,
    acimaDoTeto: 0,
    executados: 3
  });
});

describe("RunRecurringAutomationsService", () => {
  it("na hora marcada, roda nos cards da coluna com o gatilho 'recurring'", async () => {
    await RunRecurringAutomationsService(sabado("09:02"));

    expect(executarNosCardsDaColuna).toHaveBeenCalledTimes(1);
    const arg = mock(executarNosCardsDaColuna).mock.calls[0][0];
    expect(arg.event).toBe("recurring");
    expect(arg.companyId).toBe(21);
    expect(arg.actions).toEqual([{ type: "template", templateName: "x" }]);
    expect(arg.actionUserId).toBeNull();
  });

  it("fora da hora não roda", async () => {
    await RunRecurringAutomationsService(sabado("10:00"));

    expect(executarNosCardsDaColuna).not.toHaveBeenCalled();
  });

  it("só olha automações ativas, e ignora as sem gatilho recorrente", async () => {
    await RunRecurringAutomationsService(sabado("09:02"));
    expect(mock(KanbanAutomation.findAll).mock.calls[0][0].where).toEqual({ active: true });

    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: JSON.stringify([{ type: "on_enter" }]) })
    ]);
    await RunRecurringAutomationsService(sabado("09:02"));
    expect(executarNosCardsDaColuna).toHaveBeenCalledTimes(1);
  });

  it("uma automação que estoura não derruba as outras", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ id: 1 }),
      automacao({ id: 2 })
    ]);
    mock(executarNosCardsDaColuna)
      .mockRejectedValueOnce(new Error("meta fora"))
      .mockResolvedValueOnce({ elegiveis: 1, encerrados: 0, acimaDoTeto: 0, executados: 1 });

    await expect(RunRecurringAutomationsService(sabado("09:02"))).resolves.toBeUndefined();
    expect(executarNosCardsDaColuna).toHaveBeenCalledTimes(2);
  });
});
