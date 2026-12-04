/*
 * O que este arquivo trava: a etiqueta vai no card pedido (ticketId) e só da
 * empresa da conexão; coluna do funil não passa como etiqueta; etiqueta que
 * não existe nasce comum (kanban 0); e a listagem separa coluna de etiqueta.
 */
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Pipeline", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn(), create: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findOrCreate: jest.fn(), destroy: jest.fn() } }));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../EtiquetaQuePausaAgenteService", () => ({ reagirAEtiquetasDoAtendimento: jest.fn() }));

import Whatsapp from "../../../models/Whatsapp";
import Pipeline from "../../../models/Pipeline";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import EmitTicketUpdate from "../EmitTicketUpdate";
import { ListarCardsDoFunilViaApi, DefinirEtiquetasDoCardViaApi } from "../CarteiraViaApiService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ companyId: 1 });
});

describe("DefinirEtiquetasDoCardViaApi", () => {
  it("procura o card pelo ticketId DENTRO da empresa da conexão", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);
    await expect(
      DefinirEtiquetasDoCardViaApi({ whatsappId: 36, ticketId: 9, add: ["CRM"] })
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(mock(Ticket.findOne).mock.calls[0][0]).toEqual({ where: { id: 9, companyId: 1 } });
  });

  it("recusa coluna do funil passada como etiqueta", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 9 });
    mock(Tag.findAll).mockResolvedValue([{ id: 1152, name: "Ativo", kanban: 1 }]);
    await expect(
      DefinirEtiquetasDoCardViaApi({ whatsappId: 36, ticketId: 9, add: ["Ativo"] })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(TicketTag.findOrCreate).not.toHaveBeenCalled();
  });

  it("cria etiqueta comum que falta, põe e tira, e avisa a tela", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 9 });
    mock(Tag.findAll).mockResolvedValue([{ id: 5, name: "CRM", kanban: 0 }]);
    mock(Tag.create).mockResolvedValue({ id: 7, name: "Agente IA", kanban: 0 });
    mock(TicketTag.findOrCreate).mockResolvedValue([{}, true]);
    mock(TicketTag.destroy).mockResolvedValue(1);

    const r = await DefinirEtiquetasDoCardViaApi({
      whatsappId: 36,
      ticketId: 9,
      add: ["Agente IA", " Agente IA "],
      remove: ["CRM"],
      colors: { "Agente IA": "#2563EB" }
    });

    expect(mock(Tag.create).mock.calls[0][0]).toMatchObject({ name: "Agente IA", color: "#2563EB", companyId: 1, kanban: 0 });
    expect(TicketTag.findOrCreate).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ ticketId: 9, added: ["Agente IA"], removed: ["CRM"] });
    expect(EmitTicketUpdate).toHaveBeenCalledWith(9, 1);
  });

  it("valor vai silencioso no card, sem mexer em etiqueta", async () => {
    const update = jest.fn();
    mock(Ticket.findOne).mockResolvedValue({ id: 9, update });
    const r = await DefinirEtiquetasDoCardViaApi({ whatsappId: 36, ticketId: 9, value: "1499.9" });
    expect(update).toHaveBeenCalledWith({ value: 1499.9 }, { silent: true });
    expect(Tag.findAll).not.toHaveBeenCalled();
    expect(r).toEqual({ ticketId: 9, value: 1499.9, added: [], removed: [] });
  });

  it("valor negativo ou texto é 400", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 9, update: jest.fn() });
    await expect(DefinirEtiquetasDoCardViaApi({ whatsappId: 36, ticketId: 9, value: "abc" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("sem value, add nem remove é 400", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 9 });
    await expect(DefinirEtiquetasDoCardViaApi({ whatsappId: 36, ticketId: 9 })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("ListarCardsDoFunilViaApi", () => {
  it("funil de outra empresa é 404", async () => {
    mock(Pipeline.findOne).mockResolvedValue(null);
    await expect(ListarCardsDoFunilViaApi({ whatsappId: 36, pipelineId: 76 })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("separa a coluna (kanban 1) das etiquetas e converte o valor", async () => {
    mock(Pipeline.findOne).mockResolvedValue({ id: 76, name: "Clientes ativos" });
    mock(Ticket.findAll).mockResolvedValue([
      {
        id: 9,
        value: "1499.00",
        status: "closed",
        createdAt: new Date("2026-09-02"),
        updatedAt: new Date("2026-10-21"),
        contact: { number: "5511999999999", name: "Fulano – Loja" },
        tags: [
          { id: 1152, name: "Ativo", kanban: 1 },
          { id: 5, name: "Agente IA", kanban: 0 }
        ]
      }
    ]);
    const r = await ListarCardsDoFunilViaApi({ whatsappId: 36, pipelineId: 76 });
    expect(r.cards[0]).toMatchObject({
      ticketId: 9,
      value: 1499,
      column: { id: 1152, name: "Ativo" },
      tags: ["Agente IA"],
      number: "5511999999999",
      createdAt: new Date("2026-09-02")
    });
  });
});
