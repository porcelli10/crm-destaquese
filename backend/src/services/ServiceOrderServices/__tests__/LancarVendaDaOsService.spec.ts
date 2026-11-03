jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketValueHistory", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));
jest.mock("../../TicketServices/SetKanbanValueService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ ticket: {}, movedToColumn: null })
}));
// fala com o socket, que puxa config/auth (lança sem JWT_SECRET)
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/colunaDoCard", () => ({
  cardNaColunaDeFechamento: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import LancarVendaDaOsService from "../LancarVendaDaOsService";
import Ticket from "../../../models/Ticket";
import TicketValueHistory from "../../../models/TicketValueHistory";
import SetKanbanValueService from "../../TicketServices/SetKanbanValueService";
import { cardNaColunaDeFechamento } from "../../../helpers/colunaDoCard";

const mock = (fn: any) => fn as jest.Mock;
const COMPANY = 9;

const os = (extra: any = {}): any => ({
  id: 55,
  totalValue: "450.00",
  ticketId: 300,
  contactId: 70,
  ...extra
});

describe("LancarVendaDaOsService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(TicketValueHistory.count).mockResolvedValue(0);
    mock(cardNaColunaDeFechamento).mockResolvedValue(false);
    mock(Ticket.findOne).mockResolvedValue({ id: 300, value: 0 });
  });

  it("só o status concluído lança", async () => {
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "aprovado" });
    expect(r).toEqual({ lancada: false, motivo: "status" });
    expect(SetKanbanValueService).not.toHaveBeenCalled();
  });

  it("card sem valor: o total vira o valor e o card fecha", async () => {
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido", userId: 4 });
    expect(r).toEqual({ lancada: true, ticketId: 300, modo: "valor" });
    expect(SetKanbanValueService).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 300,
        companyId: COMPANY,
        value: 450,
        novaVenda: false,
        forcarFechamento: true,
        moverParaFechamento: true,
        serviceOrderId: 55,
        actionUserId: 4,
        valueDate: expect.any(String)
      })
    );
  });

  it("valor fora da coluna de fechamento era orçamento: SUBSTITUI, não soma", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 300, value: 400 });
    mock(cardNaColunaDeFechamento).mockResolvedValue(false);
    await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido" });
    expect(SetKanbanValueService).toHaveBeenCalledWith(
      expect.objectContaining({ value: 450, novaVenda: false, forcarFechamento: true })
    );
  });

  it("card que já é venda: a O.S. entra como venda nova", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 300, value: 290 });
    mock(cardNaColunaDeFechamento).mockResolvedValue(true);
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido" });
    expect(r).toEqual({ lancada: true, ticketId: 300, modo: "nova_venda" });
    expect(SetKanbanValueService).toHaveBeenCalledWith(
      expect.objectContaining({ value: 450, novaVenda: true, forcarFechamento: false })
    );
  });

  it("a mesma O.S. não vira duas vendas", async () => {
    mock(TicketValueHistory.count).mockResolvedValue(1);
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido" });
    expect(r).toEqual({ lancada: false, motivo: "ja_lancada" });
    expect(TicketValueHistory.count).toHaveBeenCalledWith({ where: { companyId: COMPANY, serviceOrderId: 55 } });
    expect(SetKanbanValueService).not.toHaveBeenCalled();
  });

  it("total zero não lança", async () => {
    const r = await LancarVendaDaOsService({ serviceOrder: os({ totalValue: "0" }), companyId: COMPANY, status: "concluido" });
    expect(r).toEqual({ lancada: false, motivo: "sem_valor" });
  });

  it("sem ticket na O.S., usa o atendimento mais recente do contato, na empresa", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 301, value: 0 });
    await LancarVendaDaOsService({ serviceOrder: os({ ticketId: null }), companyId: COMPANY, status: "concluido" });
    expect(mock(Ticket.findOne).mock.calls[0][0].where).toEqual(
      expect.objectContaining({ contactId: 70, companyId: COMPANY })
    );
    expect(SetKanbanValueService).toHaveBeenCalledWith(expect.objectContaining({ ticketId: 301 }));
  });

  it("sem atendimento nenhum, não lança", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido" });
    expect(r).toEqual({ lancada: false, motivo: "sem_atendimento" });
  });

  it("nunca lança: um erro vira motivo", async () => {
    mock(SetKanbanValueService).mockRejectedValueOnce(new Error("banco fora"));
    const r = await LancarVendaDaOsService({ serviceOrder: os(), companyId: COMPANY, status: "concluido" });
    expect(r).toEqual({ lancada: false, motivo: "erro" });
  });
});
