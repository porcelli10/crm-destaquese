jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), bulkCreate: jest.fn() }
}));

import { Op } from "sequelize";
import Tag from "../../../models/Tag";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import SyncTags from "../SyncTagsService";

const mock = (fn: any) => fn as jest.Mock;

const TICKET = 55;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findByPk).mockResolvedValue({
    id: TICKET,
    companyId: 1,
    reload: jest.fn()
  });
  // 65 = "Suporte", 10 = "Agendado": as COLUNAS do funil.
  mock(Tag.findAll).mockResolvedValue([{ id: 65 }, { id: 10 }]);
});

describe("SyncTagsService", () => {
  it("grava as etiquetas recebidas", async () => {
    await SyncTags({ ticketId: TICKET, tags: [{ id: 3 }, { id: 7 }] as any });

    expect(mock(TicketTag.bulkCreate)).toHaveBeenCalledWith([
      { tagId: 3, ticketId: TICKET },
      { tagId: 7, ticketId: TICKET }
    ]);
  });

  it("não apaga as COLUNAS do funil", async () => {
    /*
     * A posição do card no Kanban É uma tag. Um `destroy` sem ressalva tirava
     * o lead da etapa toda vez que alguém mexia no campo de tags da conversa.
     */
    await SyncTags({ ticketId: TICKET, tags: [{ id: 3 }] as any });

    expect(mock(TicketTag.destroy)).toHaveBeenCalledWith({
      where: { ticketId: TICKET, tagId: { [Op.notIn]: [65, 10] } }
    });
  });

  it("ignora coluna que venha na lista", async () => {
    // Escolher colunas aqui poria o card em duas raias ao mesmo tempo, sem
    // linha do tempo, sem automação e sem conversão.
    await SyncTags({ ticketId: TICKET, tags: [{ id: 3 }, { id: 65 }] as any });

    expect(mock(TicketTag.bulkCreate)).toHaveBeenCalledWith([
      { tagId: 3, ticketId: TICKET }
    ]);
  });

  it("limpar as etiquetas não tira o card da coluna", async () => {
    await SyncTags({ ticketId: TICKET, tags: [] as any });

    expect(mock(TicketTag.bulkCreate)).toHaveBeenCalledWith([]);
    const { where } = mock(TicketTag.destroy).mock.calls[0][0];
    expect(where.tagId).toEqual({ [Op.notIn]: [65, 10] });
  });

  it("empresa sem coluna nenhuma limpa tudo, como antes", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await SyncTags({ ticketId: TICKET, tags: [{ id: 3 }] as any });

    expect(mock(TicketTag.destroy)).toHaveBeenCalledWith({
      where: { ticketId: TICKET }
    });
  });

  it("recusa o ticket de outra empresa sem tocar nas etiquetas", async () => {
    await expect(
      SyncTags({ ticketId: TICKET, tags: [{ id: 3 }] as any, companyId: 2 })
    ).rejects.toMatchObject({ message: "ERR_NO_TICKET_FOUND" });

    expect(mock(TicketTag.destroy)).not.toHaveBeenCalled();
    expect(mock(TicketTag.bulkCreate)).not.toHaveBeenCalled();
  });

  it("ignora etiqueta que não é da empresa", async () => {
    mock(Tag.findAll)
      .mockResolvedValueOnce([{ id: 65 }, { id: 10 }]) // colunas
      .mockResolvedValueOnce([{ id: 3 }]); // das pedidas, as que são da empresa

    await SyncTags({
      ticketId: TICKET,
      tags: [{ id: 3 }, { id: 999 }] as any,
      companyId: 1
    });

    expect(mock(TicketTag.bulkCreate)).toHaveBeenCalledWith([
      { tagId: 3, ticketId: TICKET }
    ]);
  });

  it("procura as colunas da empresa DO TICKET", async () => {
    // Com `companyId` errado, as colunas de outra empresa seriam protegidas e
    // as desta, apagadas.
    await SyncTags({ ticketId: TICKET, tags: [] as any });

    expect(mock(Tag.findAll)).toHaveBeenCalledWith({
      where: { companyId: 1, kanban: 1 },
      attributes: ["id"]
    });
  });
});
