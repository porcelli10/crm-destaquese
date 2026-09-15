/*
 * As automações da raia "Em aberto" vivem com `tagId` NULO e `pipelineId`
 * preenchido. O runner precisa procurá-las por funil — sem o funil, um
 * `tagId: null` casaria com as raias de TODOS os quadros da empresa.
 */
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../ExecuteAutomationActionsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import RunEnterAutomationsService from "../RunEnterAutomationsService";
import KanbanAutomation from "../../../models/KanbanAutomation";
import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";

const m = (fn: unknown) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  m(KanbanAutomation.findAll).mockResolvedValue([
    {
      id: 9,
      name: "Boas-vindas",
      triggers: JSON.stringify([{ type: "on_enter" }]),
      actions: JSON.stringify([{ type: "notify", userIds: [1] }]),
      tag: null
    }
  ]);
});

describe("RunEnterAutomationsService — raia Em aberto", () => {
  it("tagId nulo procura por funil, e o nome da raia vai para o aviso", async () => {
    await RunEnterAutomationsService({
      ticketId: 42,
      tagId: null,
      pipelineId: 7,
      nomeDaRaia: "Leads novos",
      companyId: 21,
      event: "on_enter"
    });

    expect(m(KanbanAutomation.findAll).mock.calls[0][0].where).toEqual({
      companyId: 21,
      tagId: null,
      pipelineId: 7,
      active: true
    });
    expect(m(ExecuteAutomationActionsService).mock.calls[0][3]).toMatchObject({
      coluna: "Leads novos",
      tagId: null,
      automationId: 9
    });
  });

  it("tagId nulo SEM funil não consulta nada — casaria com a raia de todos os quadros", async () => {
    await RunEnterAutomationsService({ ticketId: 42, tagId: null, companyId: 21 });
    expect(KanbanAutomation.findAll).not.toHaveBeenCalled();
  });

  it("coluna de verdade continua como sempre, sem pipelineId no where", async () => {
    m(KanbanAutomation.findAll).mockResolvedValue([]);
    await RunEnterAutomationsService({ ticketId: 42, tagId: 40, companyId: 21 });
    expect(m(KanbanAutomation.findAll).mock.calls[0][0].where).toEqual({
      companyId: 21,
      tagId: 40,
      active: true
    });
  });
});
