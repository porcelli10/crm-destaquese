/*
 * As notas passaram a ser escritas DENTRO do card do Kanban em 2026-09-18.
 * O que este arquivo trava: a empresa vem do token (o ticket é procurado nela
 * e o contato sai do ticket, nunca do corpo), e quem escreveu apaga a própria
 * nota — admin apaga qualquer uma.
 */
jest.mock("../../models/TicketNote", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../services/TicketNoteService/AvisarNotaInternaService", () => ({
  __esModule: true,
  default: jest.fn(),
  emitirNota: jest.fn()
}));
jest.mock("../../services/TicketNoteService/ListTicketNotesService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketNoteService/CreateTicketNoteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketNoteService/UpdateTicketNoteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketNoteService/ShowTicketNoteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketNoteService/FindAllTicketNotesService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketNoteService/DeleteTicketNoteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock(
  "../../services/TicketNoteService/FindNotesByContactIdAndTicketId",
  () => ({ __esModule: true, default: jest.fn() })
);

import { store, remove, findFilteredList } from "../TicketNoteController";
import TicketNote from "../../models/TicketNote";
import Ticket from "../../models/Ticket";
import CreateTicketNoteService from "../../services/TicketNoteService/CreateTicketNoteService";
import ShowTicketNoteService from "../../services/TicketNoteService/ShowTicketNoteService";
import DeleteTicketNoteService from "../../services/TicketNoteService/DeleteTicketNoteService";
import FindNotesByContactIdAndTicketId from "../../services/TicketNoteService/FindNotesByContactIdAndTicketId";

const mock = (fn: any) => fn as jest.Mock;

const res = () => {
  const r: any = {};
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};

const req = (extra: any = {}): any => ({
  user: { id: 55, companyId: 21, profile: "user" },
  body: {},
  params: {},
  query: {},
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findOne).mockResolvedValue({ id: 42, contactId: 900 });
  mock(CreateTicketNoteService).mockResolvedValue({ id: 7 });
  mock(TicketNote.findByPk).mockResolvedValue({
    id: 7,
    note: "liguei",
    user: { id: 55, name: "Ana" }
  });
  mock(ShowTicketNoteService).mockResolvedValue({ id: 7, userId: 55 });
  mock(FindNotesByContactIdAndTicketId).mockResolvedValue([]);
});

describe("store", () => {
  it("procura o ticket na EMPRESA do token e tira o contato dele, não do corpo", async () => {
    await store(
      req({ body: { note: "liguei, caixa postal", ticketId: 42, contactId: 1 } }),
      res()
    );

    expect(mock(Ticket.findOne).mock.calls[0][0].where).toEqual({
      id: 42,
      companyId: 21
    });
    expect(CreateTicketNoteService).toHaveBeenCalledWith({
      note: "liguei, caixa postal",
      ticketId: 42,
      contactId: 900,
      userId: 55
    });
  });

  it("ticket de outra empresa → 404, sem gravar", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);

    const erro: any = await store(
      req({ body: { note: "x y z", ticketId: 42 } }),
      res()
    ).catch(e => e);

    expect(erro.statusCode).toBe(404);
    expect(CreateTicketNoteService).not.toHaveBeenCalled();
  });

  it("devolve a nota COM o autor, para a tela acrescentar sem recarregar", async () => {
    const r = res();
    await store(req({ body: { note: "liguei", ticketId: 42 } }), r);

    expect(r.json).toHaveBeenCalledWith(
      expect.objectContaining({ user: { id: 55, name: "Ana" } })
    );
  });
});

describe("remove", () => {
  it("quem escreveu apaga a própria nota", async () => {
    await remove(req({ params: { id: "7" } }), res());

    expect(DeleteTicketNoteService).toHaveBeenCalledWith("7", 21);
  });

  it("atendente não apaga nota de outra pessoa", async () => {
    mock(ShowTicketNoteService).mockResolvedValue({ id: 7, userId: 99 });

    const erro: any = await remove(req({ params: { id: "7" } }), res()).catch(
      e => e
    );

    expect(erro.statusCode).toBe(403);
    expect(DeleteTicketNoteService).not.toHaveBeenCalled();
  });

  it("admin apaga qualquer uma", async () => {
    mock(ShowTicketNoteService).mockResolvedValue({ id: 7, userId: 99 });

    await remove(
      req({ params: { id: "7" }, user: { id: 1, companyId: 21, profile: "admin" } }),
      res()
    );

    expect(DeleteTicketNoteService).toHaveBeenCalledWith("7", 21);
  });
});

describe("findFilteredList", () => {
  it("passa a empresa do token e aceita só o ticketId", async () => {
    await findFilteredList(req({ query: { ticketId: "42" } }), res());

    expect(FindNotesByContactIdAndTicketId).toHaveBeenCalledWith({
      contactId: undefined,
      ticketId: "42",
      companyId: 21
    });
  });

  it("sem ticketId é 400", async () => {
    const erro: any = await findFilteredList(req(), res()).catch(e => e);

    expect(erro.statusCode).toBe(400);
  });
});
