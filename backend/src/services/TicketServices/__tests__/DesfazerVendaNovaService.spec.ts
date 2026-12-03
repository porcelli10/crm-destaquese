jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (fn: any) => fn("trx")) }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/TicketValueHistory", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/FinancialEntry", () => ({ __esModule: true, default: { destroy: jest.fn() } }));
jest.mock("../../FinancialServices/SincronizarCaixaDoCardService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../RegistrarComissaoDaVendaService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

import DesfazerVendaNovaService from "../DesfazerVendaNovaService";
import Ticket from "../../../models/Ticket";
import TicketValueHistory from "../../../models/TicketValueHistory";
import FinancialEntry from "../../../models/FinancialEntry";
import SincronizarCaixaDoCardService from "../../FinancialServices/SincronizarCaixaDoCardService";

const mock = (f: any) => f as jest.Mock;

const card = (over: any = {}) => {
  const t: any = { id: 265648, value: "1598.00", valueAt: new Date("2026-11-28"), ...over };
  t.update = jest.fn(async (c: any) => Object.assign(t, c));
  return t;
};
const linha = (over: any = {}) => {
  const l: any = {
    id: 1801, value: "1598.00", previousValue: "799.00", isAdditionalSale: true,
    serviceOrderId: null, userId: 1, ...over
  };
  l.destroy = jest.fn();
  return l;
};

const req = (over: any = {}) => ({
  ticketId: 265648, companyId: 1, historyId: 1801, actionUserId: 1, ehAdmin: false, ...over
});

describe("DesfazerVendaNovaService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("caso Jeferson: tira os 799 repetidos, apaga a receita da linha e a linha", async () => {
    const t = card();
    const l = linha();
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(TicketValueHistory.findOne).mockResolvedValue(l);

    const r = await DesfazerVendaNovaService(req());

    expect(r.valorDesfeito).toBe(799);
    expect(t.update).toHaveBeenCalledWith(expect.objectContaining({ value: 799 }), { transaction: "trx" });
    expect(FinancialEntry.destroy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 1, ticketId: 265648, saleHistoryId: 1801 } })
    );
    expect(l.destroy).toHaveBeenCalled();
    expect(SincronizarCaixaDoCardService).toHaveBeenCalledWith({ ticketId: 265648, companyId: 1 });
  });

  it("primeira venda não se desfaz por aqui", async () => {
    mock(Ticket.findOne).mockResolvedValue(card());
    mock(TicketValueHistory.findOne).mockResolvedValue(linha({ isAdditionalSale: false }));
    await expect(DesfazerVendaNovaService(req())).rejects.toMatchObject({ statusCode: 400 });
  });

  it("venda de O.S. não se desfaz por aqui", async () => {
    mock(Ticket.findOne).mockResolvedValue(card());
    mock(TicketValueHistory.findOne).mockResolvedValue(linha({ serviceOrderId: 9 }));
    await expect(DesfazerVendaNovaService(req())).rejects.toMatchObject({ statusCode: 400 });
  });

  it("outro usuário só desfaz se for admin", async () => {
    mock(Ticket.findOne).mockResolvedValue(card());
    mock(TicketValueHistory.findOne).mockResolvedValue(linha({ userId: 5 }));
    await expect(DesfazerVendaNovaService(req())).rejects.toMatchObject({ statusCode: 403 });

    mock(TicketValueHistory.findOne).mockResolvedValue(linha({ userId: 5 }));
    await expect(DesfazerVendaNovaService(req({ ehAdmin: true }))).resolves.toMatchObject({ valorDesfeito: 799 });
  });

  it("linha de outro card ou empresa: 404", async () => {
    mock(Ticket.findOne).mockResolvedValue(card());
    mock(TicketValueHistory.findOne).mockResolvedValue(null);
    await expect(DesfazerVendaNovaService(req())).rejects.toMatchObject({ statusCode: 404 });
  });
});
