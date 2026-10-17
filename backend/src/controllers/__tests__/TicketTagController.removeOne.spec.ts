/*
 * `DELETE /ticket-tags/:ticketId/:tagId` — tirar UMA etiqueta, para quem marcou
 * no dedo pelo card do Kanban e quer desmarcar.
 *
 * O que este arquivo trava: a empresa vem do token (ticket e tag são
 * procurados nela), e a COLUNA do funil não sai por aqui — etapa se muda
 * movendo o card, caminho que registra na linha do tempo, dispara automação e
 * devolve a conversão.
 */
jest.mock("../../services/MetaAdsServices/SendTicketLeadConversionService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), findOrCreate: jest.fn() }
}));
// O controller passou a importar o EnviarParaSuporteService (2026-10-17), que
// puxa o UpdateTicketService → config/auth, que LANÇA sem JWT_SECRET.
jest.mock("../../services/TicketServices/EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/MetaAdsServices/SendTicketConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock(
  "../../services/GoogleAdsServices/SendTicketGoogleConversionService",
  () => ({ __esModule: true, default: jest.fn() })
);

import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "../../services/TicketServices/EmitTicketUpdate";
import { removeOne } from "../TicketTagController";

const mock = (fn: any) => fn as jest.Mock;

const req = (ticketId: string, tagId: string, companyId = 1) =>
  ({ params: { ticketId, tagId }, user: { companyId } } as any);

const res = () => {
  const r: any = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r;
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findOne).mockResolvedValue({ id: 5, companyId: 1 });
  mock(TicketTag.destroy).mockResolvedValue(1);
});

describe("TicketTagController.removeOne", () => {
  it("tira a etiqueta e avisa a tela", async () => {
    mock(Tag.findOne).mockResolvedValue({ id: 685, kanban: 0 });
    const r = res();

    await removeOne(req("5", "685"), r);

    expect(mock(TicketTag.destroy)).toHaveBeenCalledWith({
      where: { ticketId: 5, tagId: 685 }
    });
    expect(EmitTicketUpdate).toHaveBeenCalledWith(5, 1);
    expect(r.status).toHaveBeenCalledWith(200);
  });

  it("recusa COLUNA do funil", async () => {
    mock(Tag.findOne).mockResolvedValue({ id: 227, kanban: 1 });

    await expect(removeOne(req("5", "227"), res())).rejects.toMatchObject({
      statusCode: 400
    });
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("ticket de outra empresa não é encontrado", async () => {
    // A empresa vem do token: id na URL não abre a porta do vizinho.
    mock(Ticket.findOne).mockResolvedValue(null);

    await expect(removeOne(req("5", "685"), res())).rejects.toMatchObject({
      statusCode: 404
    });
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("tag de outra empresa não é encontrada", async () => {
    mock(Tag.findOne).mockResolvedValue(null);

    await expect(removeOne(req("5", "999"), res())).rejects.toMatchObject({
      statusCode: 404
    });
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("procura ticket e tag na empresa do token", async () => {
    mock(Tag.findOne).mockResolvedValue({ id: 685, kanban: 0 });

    await removeOne(req("5", "685", 42), res());

    expect(mock(Ticket.findOne)).toHaveBeenCalledWith({
      where: { id: "5", companyId: 42 }
    });
    expect(mock(Tag.findOne)).toHaveBeenCalledWith({
      where: { id: "685", companyId: 42 }
    });
  });
});
