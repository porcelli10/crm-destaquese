const setting = jest.fn();
const ticketFindOne = jest.fn();
const ticketTagFindOne = jest.fn();
const raiaDoFunil = jest.fn();
const kanbanList = jest.fn();

jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: (...a: any[]) => setting(...a)
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => ticketFindOne(...a) }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => ticketTagFindOne(...a) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../TagServices/KanbanListService", () => ({
  __esModule: true,
  default: (...a: any[]) => kanbanList(...a)
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  raiaDoFunil: (...a: any[]) => raiaDoFunil(...a)
}));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn() } }));

import TravaDaRaiaAoFinalizarService from "../TravaDaRaiaAoFinalizarService";

const ticket = { id: 5, status: "open", isGroup: false, pipelineId: null };

beforeEach(() => {
  jest.clearAllMocks();
  setting.mockResolvedValue({ value: "enabled" });
  ticketFindOne.mockResolvedValue(ticket);
  ticketTagFindOne.mockResolvedValue(null);
  raiaDoFunil.mockResolvedValue({ pipelineId: 3, nome: "Em aberto" });
  kanbanList.mockResolvedValue([{ id: 10, name: "Agendado", color: "#000" }]);
});

describe("TravaDaRaiaAoFinalizarService", () => {
  it("trava o card sem coluna e devolve as colunas do funil", async () => {
    const r = await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 });
    expect(r).toEqual({
      raia: "Em aberto",
      pipelineId: 3,
      colunas: [{ id: 10, name: "Agendado", color: "#000" }]
    });
    expect(kanbanList).toHaveBeenCalledWith({ companyId: 1, pipelineId: 3 });
  });

  it("opção desligada (ou ausente) não trava", async () => {
    setting.mockResolvedValue(undefined);
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
    expect(ticketFindOne).not.toHaveBeenCalled();
  });

  it("card numa coluna não trava", async () => {
    ticketTagFindOne.mockResolvedValue({ ticketId: 5 });
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
  });

  it("grupo e atendimento já encerrado não travam", async () => {
    ticketFindOne.mockResolvedValue({ ...ticket, isGroup: true });
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
    ticketFindOne.mockResolvedValue({ ...ticket, status: "closed" });
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
  });

  it("funil sem colunas não trava — não haveria para onde mover", async () => {
    kanbanList.mockResolvedValue([]);
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
  });

  it("procura o ticket na empresa e só conta etiqueta de Kanban", async () => {
    await TravaDaRaiaAoFinalizarService({ companyId: 7, ticketId: 5 });
    expect(ticketFindOne.mock.calls[0][0].where).toEqual({ id: 5, companyId: 7 });
    const inc = ticketTagFindOne.mock.calls[0][0].include[0];
    expect(inc.required).toBe(true);
    expect(inc.where).toEqual({ kanban: 1, companyId: 7 });
  });

  it("na dúvida não trava", async () => {
    ticketFindOne.mockRejectedValue(new Error("banco fora"));
    expect(await TravaDaRaiaAoFinalizarService({ companyId: 1, ticketId: 5 })).toBeNull();
  });
});
