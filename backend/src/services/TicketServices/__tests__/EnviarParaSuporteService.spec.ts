/*
 * "Suporte" é etiqueta, não coluna (2026-10-17). Este é o ponto único de
 * entrada na fila de suporte; o que importa é: a etiqueta entra uma vez só,
 * `open` volta para a fila SEM soltar o agente, a entrada avisa/registra/
 * dispara, e a empresa ainda com a COLUNA segue pelo caminho antigo.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOrCreate: jest.fn() }
}));
jest.mock("../UpdateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ moved: true }))
}));
jest.mock("../NotificarSuporteService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import EnviarParaSuporteService, {
  etiquetaDeSuporteDaEmpresa
} from "../EnviarParaSuporteService";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import UpdateTicketService from "../UpdateTicketService";
import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";
import NotificarSuporteService from "../NotificarSuporteService";
import EmitTicketUpdate from "../EmitTicketUpdate";
import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";

const m = (x: unknown) => x as jest.Mock;

const etiqueta = { id: 7, name: "Suporte", kanban: 0, companyId: 1 };
const coluna = { id: 8, name: "Suporte", kanban: 1, companyId: 1 };

beforeEach(() => {
  jest.clearAllMocks();
  m(Tag.findAll).mockResolvedValue([{ id: 3, name: "Agendado", kanban: 1 }, etiqueta]);
  m(TicketTag.findOrCreate).mockResolvedValue([{}, true]);
});

describe("etiquetaDeSuporteDaEmpresa", () => {
  it("acha pelo nome, ignorando caixa e espaços", async () => {
    m(Tag.findAll).mockResolvedValue([{ id: 9, name: " suporte ", kanban: 0 }]);
    const t = await etiquetaDeSuporteDaEmpresa(1);
    expect(t.id).toBe(9);
    expect(Tag.create).not.toHaveBeenCalled();
  });

  it("cria como etiqueta comum quando a empresa não tem", async () => {
    m(Tag.findAll).mockResolvedValue([]);
    m(Tag.create).mockResolvedValue({ id: 10, name: "Suporte", kanban: 0 });
    const t = await etiquetaDeSuporteDaEmpresa(1);
    expect(Tag.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Suporte", kanban: 0, companyId: 1 })
    );
    expect(t.id).toBe(10);
  });
});

describe("EnviarParaSuporteService", () => {
  it("open: põe a etiqueta, volta para a fila sem soltar o agente, avisa e registra", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "open", userId: 9 });

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1, actionUserId: 4 });

    expect(r.entrou).toBe(true);
    expect(TicketTag.findOrCreate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ticketId: 55, tagId: 7 } })
    );
    expect(UpdateTicketService).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 55,
        ticketData: { status: "pending", userId: null },
        paraFilaDeSuporte: true,
        actionUserId: "4"
      })
    );
    expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "column_changed",
        payload: expect.objectContaining({ toTagId: 7, toTagName: "Suporte", etiqueta: true })
      })
    );
    expect(NotificarSuporteService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 55, companyId: 1 })
    );
    expect(RunEnterAutomationsService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 55, tagId: 7, event: "on_enter" })
    );
    expect(EmitTicketUpdate).toHaveBeenCalledWith(55, 1);
    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
  });

  it("manterAceito (API do agente): atendimento aceito fica com a equipe, sem etiqueta", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "open", userId: 9 });

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1, manterAceito: true });

    expect(r.entrou).toBe(false);
    expect(r.mantidoComAEquipe).toBe(true);
    expect(TicketTag.findOrCreate).not.toHaveBeenCalled();
    expect(UpdateTicketService).not.toHaveBeenCalled();
    expect(NotificarSuporteService).not.toHaveBeenCalled();
  });

  it("manterAceito não muda nada em atendimento na fila", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "pending", userId: null });

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1, manterAceito: true });

    expect(r.entrou).toBe(true);
    expect(TicketTag.findOrCreate).toHaveBeenCalled();
  });

  it("pending: só a etiqueta — não mexe no status", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "pending", userId: null });

    await EnviarParaSuporteService({ ticketId: 55, companyId: 1 });

    expect(UpdateTicketService).not.toHaveBeenCalled();
    expect(NotificarSuporteService).toHaveBeenCalled();
  });

  it("já estava no suporte: não avisa nem registra de novo", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "pending", userId: null });
    m(TicketTag.findOrCreate).mockResolvedValue([{}, false]);

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1 });

    expect(r.entrou).toBe(false);
    expect(NotificarSuporteService).not.toHaveBeenCalled();
    expect(RegistrarEventoDoTicketService).not.toHaveBeenCalled();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
    expect(EmitTicketUpdate).toHaveBeenCalled();
  });

  it("empresa ainda com a COLUNA Suporte segue pelo caminho antigo", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "open", userId: 9 });
    m(Tag.findAll).mockResolvedValue([coluna]);

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1, actionUserId: 4 });

    expect(SetTicketKanbanColumnService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 55, tagId: 8, companyId: 1, actionUserId: 4 })
    );
    expect(TicketTag.findOrCreate).not.toHaveBeenCalled();
    expect(r.entrou).toBe(true);
  });

  it("com coluna velha E etiqueta nova, prefere a etiqueta", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "pending", userId: null });
    m(Tag.findAll).mockResolvedValue([etiqueta, coluna]);

    await EnviarParaSuporteService({ ticketId: 55, companyId: 1 });

    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(TicketTag.findOrCreate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ticketId: 55, tagId: 7 } })
    );
  });

  it("falha ao voltar para a fila não derruba a entrada no suporte", async () => {
    m(Ticket.findOne).mockResolvedValue({ id: 55, status: "open", userId: 9 });
    m(UpdateTicketService).mockRejectedValueOnce(new Error("banco fora"));

    const r = await EnviarParaSuporteService({ ticketId: 55, companyId: 1 });

    expect(r.entrou).toBe(true);
    expect(NotificarSuporteService).toHaveBeenCalled();
  });

  it("ticket de outra empresa: 404", async () => {
    m(Ticket.findOne).mockResolvedValue(null);
    await expect(
      EnviarParaSuporteService({ ticketId: 55, companyId: 1 })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
