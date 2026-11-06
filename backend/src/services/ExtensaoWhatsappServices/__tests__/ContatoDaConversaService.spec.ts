jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/Task", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/TicketNote", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../helpers/FindContactByNumber", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../ContactAgentFieldServices/ShowFichaService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ campos: [], lista: [] })
}));
jest.mock("../../ServiceOrderServices/OsEmAndamentoPorContatoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(new Map())
}));

import ContatoDaConversaService from "../ContatoDaConversaService";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import Contact from "../../../models/Contact";
import Tag from "../../../models/Tag";
import Task from "../../../models/Task";
import Ticket from "../../../models/Ticket";
import TicketNote from "../../../models/TicketNote";
import TicketTag from "../../../models/TicketTag";
import User from "../../../models/User";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 9;

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketNote.findAll).mockResolvedValue([]);
  mock(Task.findAll).mockResolvedValue([]);
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(Tag.findAll).mockResolvedValue([]);
});

describe("ContatoDaConversaService", () => {
  it("telefone curto é recusado sem consultar", async () => {
    const erro = await ContatoDaConversaService({ companyId: EMPRESA, telefone: "123" }).catch(e => e);
    expect(erro.statusCode).toBe(400);
    expect(FindContactByNumber).not.toHaveBeenCalled();
  });

  it("número que não é contato devolve encontrado=false com os dígitos", async () => {
    mock(FindContactByNumber).mockResolvedValue(null);
    const r = await ContatoDaConversaService({ companyId: EMPRESA, telefone: "+55 92 99401-3297" });
    expect(r).toEqual({ encontrado: false, telefone: "5592994013297" });
    expect(FindContactByNumber).toHaveBeenCalledWith("5592994013297", EMPRESA);
  });

  it("contactId é procurado DENTRO da empresa do token", async () => {
    mock(Contact.findOne).mockResolvedValue(null);
    await ContatoDaConversaService({ companyId: EMPRESA, contactId: 77 });
    expect(mock(Contact.findOne).mock.calls[0][0].where).toMatchObject({ id: 77, companyId: EMPRESA });
  });

  it("separa a coluna do Kanban das etiquetas comuns e prefere o atendimento em andamento", async () => {
    mock(FindContactByNumber).mockResolvedValue({ id: 5, name: "Maria", number: "559294013297", email: "" });
    mock(Ticket.findOne).mockResolvedValueOnce({
      id: 40, uuid: "u-40", status: "open", value: "150.00", pipelineId: 3, userId: 8
    });
    mock(TicketTag.findAll).mockResolvedValue([{ tagId: 1 }, { tagId: 2 }]);
    mock(Tag.findAll).mockResolvedValue([
      { id: 1, name: "Orçamento", color: "#f00", kanban: 1 },
      { id: 2, name: "VIP", color: "#0f0", kanban: 0 }
    ]);
    mock(User.findOne).mockResolvedValue({ name: "Ana" });

    const r: any = await ContatoDaConversaService({ companyId: EMPRESA, telefone: "559294013297" });

    expect(mock(Ticket.findOne).mock.calls[0][0].where).toMatchObject({ contactId: 5, companyId: EMPRESA });
    expect(r.atendimento).toMatchObject({
      uuid: "u-40",
      value: 150,
      dono: "Ana",
      coluna: { id: 1, name: "Orçamento" },
      etiquetas: [{ id: 2, name: "VIP", color: "#0f0" }]
    });
    expect(mock(Tag.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
  });

  it("contato sem atendimento volta com atendimento nulo, sem quebrar", async () => {
    mock(FindContactByNumber).mockResolvedValue({ id: 5, name: "Maria", number: "559294013297" });
    mock(Ticket.findOne).mockResolvedValue(null);
    const r: any = await ContatoDaConversaService({ companyId: EMPRESA, telefone: "559294013297" });
    expect(r.encontrado).toBe(true);
    expect(r.atendimento).toBeNull();
    expect(TicketTag.findAll).not.toHaveBeenCalled();
  });
});
