jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
// Os dois falam com o socket (e o SetTicketStageService puxa config/auth):
// sem os mocks a suíte nem carrega.
jest.mock("../SetTicketStageService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../DeleteTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../../../libs/salasDeSocket", () => ({ salaDeFila: jest.fn(() => "sala") }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import AcaoEmLoteNoKanbanService, { TETO_POR_LOTE } from "../AcaoEmLoteNoKanbanService";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import SetTicketStageService from "../SetTicketStageService";
import DeleteTicketService from "../DeleteTicketService";
import { getIO } from "../../../libs/socket";
import AppError from "../../../errors/AppError";

const m = (fn: unknown) => fn as jest.Mock;

const emit = jest.fn();
const io = { to: jest.fn() };
io.to.mockReturnValue({ ...io, emit });

beforeEach(() => {
  jest.clearAllMocks();
  io.to.mockReturnValue({ ...io, emit });
  m(getIO).mockReturnValue(io);
  m(Ticket.findAll).mockResolvedValue([
    { id: 1, status: "closed", queueId: null, companyId: 21 },
    { id: 2, status: "open", queueId: null, companyId: 21 }
  ]);
  m(Tag.findOne).mockResolvedValue({ id: 40, name: "Fechado" });
  m(SetTicketStageService).mockResolvedValue({ moved: true });
  m(DeleteTicketService).mockResolvedValue({});
});

describe("AcaoEmLoteNoKanbanService — mover", () => {
  it("move cada card pela implementação única, com quem clicou, e conta", async () => {
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21,
      actionUserId: 5,
      acao: "mover",
      ticketIds: [1, 2],
      tagId: 40
    });

    expect(m(SetTicketStageService).mock.calls.map(c => c[0])).toEqual([
      { ticketId: 1, tagId: 40, companyId: 21, actionUserId: 5 },
      { ticketId: 2, tagId: 40, companyId: 21, actionUserId: 5 }
    ]);
    expect(r).toEqual({ acao: "mover", pedidos: 2, ok: 2, semMudanca: 0, falhas: [] });
  });

  it("tagId nulo é a raia padrão (Em aberto) — passa nulo adiante, sem procurar coluna", async () => {
    await AcaoEmLoteNoKanbanService({
      companyId: 21,
      actionUserId: 5,
      acao: "mover",
      ticketIds: [1],
      tagId: null
    });
    expect(Tag.findOne).not.toHaveBeenCalled();
    expect(m(SetTicketStageService).mock.calls[0][0].tagId).toBeNull();
  });

  it("coluna de destino inexistente ou de outra empresa recusa ANTES de tocar em card", async () => {
    m(Tag.findOne).mockResolvedValue(null);
    const e = await AcaoEmLoteNoKanbanService({
      companyId: 21,
      actionUserId: 5,
      acao: "mover",
      ticketIds: [1, 2],
      tagId: 99
    }).catch(x => x);

    expect(e).toBeInstanceOf(AppError);
    expect(e.statusCode).toBe(404);
    expect(m(Tag.findOne).mock.calls[0][0].where).toEqual({ id: 99, companyId: 21, kanban: 1 });
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("card que já estava na coluna conta como semMudanca, não como falha", async () => {
    m(SetTicketStageService).mockResolvedValueOnce({ moved: false }).mockResolvedValueOnce({ moved: true });
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "mover", ticketIds: [1, 2], tagId: 40
    });
    expect(r.ok).toBe(1);
    expect(r.semMudanca).toBe(1);
    expect(r.falhas).toEqual([]);
  });

  it("id de outra empresa vira falha nomeada e não é tocado; os demais seguem", async () => {
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "mover", ticketIds: [1, 999, 2], tagId: 40
    });
    expect(m(Ticket.findAll).mock.calls[0][0].where).toMatchObject({ companyId: 21 });
    expect(SetTicketStageService).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(2);
    expect(r.falhas).toEqual([{ ticketId: 999, motivo: "Atendimento não encontrado" }]);
  });

  it("uma falha no meio não derruba o resto, e vai para a lista com o motivo", async () => {
    m(SetTicketStageService)
      .mockRejectedValueOnce(new AppError("Coluna travada", 400))
      .mockResolvedValueOnce({ moved: true });
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "mover", ticketIds: [1, 2], tagId: 40
    });
    expect(r.ok).toBe(1);
    expect(r.falhas).toEqual([{ ticketId: 1, motivo: "Coluna travada" }]);
  });

  it("é em SÉRIE: o segundo só começa quando o primeiro terminou", async () => {
    const ordem: string[] = [];
    m(SetTicketStageService).mockImplementation(async ({ ticketId }) => {
      ordem.push(`inicio ${ticketId}`);
      await new Promise(r => setTimeout(r, 5));
      ordem.push(`fim ${ticketId}`);
      return { moved: true };
    });
    await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "mover", ticketIds: [1, 2], tagId: 40
    });
    expect(ordem).toEqual(["inicio 1", "fim 1", "inicio 2", "fim 2"]);
  });
});

describe("AcaoEmLoteNoKanbanService — excluir", () => {
  it("apaga pelo DeleteTicketService e emite o mesmo delete do controller", async () => {
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "excluir", ticketIds: [1, 2]
    });
    expect(m(DeleteTicketService).mock.calls.map(c => c[0])).toEqual(["1", "2"]);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls[0]).toEqual(["company-21-ticket", { action: "delete", ticketId: 1 }]);
    expect(r.ok).toBe(2);
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("sem socket (script) a exclusão continua contando como feita", async () => {
    m(getIO).mockImplementation(() => { throw new Error("Socket IO not initialized"); });
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: null, acao: "excluir", ticketIds: [1]
    });
    expect(r.ok).toBe(1);
    expect(r.falhas).toEqual([]);
  });
});

describe("AcaoEmLoteNoKanbanService — entrada", () => {
  it("recusa ação desconhecida, lista vazia, lixo e o teto — sem consultar nada", async () => {
    const erro = async (p: any) =>
      AcaoEmLoteNoKanbanService({ companyId: 21, actionUserId: 5, ...p }).catch(x => x);

    expect((await erro({ acao: "apagar", ticketIds: [1] })).statusCode).toBe(400);
    expect((await erro({ acao: "mover", ticketIds: [], tagId: 40 })).statusCode).toBe(400);
    expect((await erro({ acao: "mover", ticketIds: ["x", -1, 0], tagId: 40 })).statusCode).toBe(400);
    expect((await erro({ acao: "mover", ticketIds: "1,2", tagId: 40 })).statusCode).toBe(400);
    const demais = Array.from({ length: TETO_POR_LOTE + 1 }, (_, i) => i + 1);
    expect((await erro({ acao: "excluir", ticketIds: demais })).statusCode).toBe(400);
    expect(Ticket.findAll).not.toHaveBeenCalled();
  });

  it("ids repetidos e em string contam uma vez", async () => {
    const r = await AcaoEmLoteNoKanbanService({
      companyId: 21, actionUserId: 5, acao: "mover", ticketIds: ["1", 1, "2"], tagId: 40
    });
    expect(r.pedidos).toBe(2);
    expect(SetTicketStageService).toHaveBeenCalledTimes(2);
  });
});
