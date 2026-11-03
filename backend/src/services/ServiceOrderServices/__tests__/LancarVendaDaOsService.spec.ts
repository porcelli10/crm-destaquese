jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketValueHistory", () => ({
  __esModule: true,
  default: { count: jest.fn(), findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (fn: any) => fn("trx")) }
}));
jest.mock("../../TicketServices/RegistrarComissaoDaVendaService", () => ({
  __esModule: true,
  default: jest.fn()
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

import LancarVendaDaOsService, { AjustarVendaDaOsService } from "../LancarVendaDaOsService";
import sequelize from "../../../database";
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

describe("AjustarVendaDaOsService — o total da O.S. concluída mudou", () => {
  const concluida = (extra: any = {}) =>
    os({ status: "concluido", closedAt: new Date("2026-11-03T15:00:00Z"), ...extra });

  beforeEach(() => {
    jest.clearAllMocks();
    mock(sequelize.transaction).mockImplementation(async (fn: any) => fn("trx"));
    mock(TicketValueHistory.count).mockResolvedValue(0);
    mock(cardNaColunaDeFechamento).mockResolvedValue(false);
  });

  it("O.S. é a única venda: o card fica EXATAMENTE com o total novo", async () => {
    // a O.S. substituiu um orçamento de 400 (linha 400 -> 450); alguém ainda
    // mexeu no card à mão (470)
    const linha: any = { id: 9, ticketId: 300, value: 450, previousValue: 400, isAdditionalSale: false, update: jest.fn() };
    mock(TicketValueHistory.findOne).mockResolvedValue(linha);
    mock(TicketValueHistory.findAll).mockResolvedValue([]);
    const ticket: any = { id: 300, value: 470, update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const r = await AjustarVendaDaOsService({
      serviceOrder: concluida({ totalValue: "500.00" }),
      companyId: COMPANY
    });

    expect(r).toEqual({ ajustada: true, ticketId: 300, valor: 500 });
    expect(ticket.update).toHaveBeenCalledWith({ value: 500 }, { transaction: "trx" });
    expect(linha.update).toHaveBeenCalledWith({ value: 500 }, { transaction: "trx" });
  });

  it("O.S. somada a uma venda anterior: card = venda anterior + total novo + outras novas", async () => {
    // venda de 290, depois a O.S. de 450 (linha 290 -> 740), depois outra
    // venda nova de 100 (740 -> 840)
    const linha: any = { id: 9, ticketId: 300, value: 740, previousValue: 290, isAdditionalSale: true, update: jest.fn() };
    mock(TicketValueHistory.findOne).mockResolvedValue(linha);
    mock(TicketValueHistory.findAll).mockResolvedValue([
      linha,
      { id: 12, value: 840, previousValue: 740, isAdditionalSale: true }
    ]);
    const ticket: any = { id: 300, value: 840, update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValue(ticket);

    await AjustarVendaDaOsService({ serviceOrder: concluida({ totalValue: "500" }), companyId: COMPANY });
    expect(ticket.update).toHaveBeenCalledWith({ value: 890 }, { transaction: "trx" });
    expect(linha.update).toHaveBeenCalledWith({ value: 790 }, { transaction: "trx" });
  });

  it("total zerado: o card desce e perde a data", async () => {
    const linha: any = { id: 9, ticketId: 300, value: 450, previousValue: 0, isAdditionalSale: false, update: jest.fn() };
    mock(TicketValueHistory.findOne).mockResolvedValue(linha);
    mock(TicketValueHistory.findAll).mockResolvedValue([]);
    const ticket: any = { id: 300, value: 450, update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValue(ticket);

    await AjustarVendaDaOsService({ serviceOrder: concluida({ totalValue: "0" }), companyId: COMPANY });
    expect(ticket.update).toHaveBeenCalledWith({ value: 0, valueAt: null }, { transaction: "trx" });
  });

  it("nada mudou: não mexe em nada", async () => {
    mock(TicketValueHistory.findOne).mockResolvedValue({ id: 9, ticketId: 300, value: 450, previousValue: 0, isAdditionalSale: false, update: jest.fn() });
    mock(TicketValueHistory.findAll).mockResolvedValue([]);
    const ticket: any = { id: 300, value: 450, update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValue(ticket);
    const r = await AjustarVendaDaOsService({ serviceOrder: concluida(), companyId: COMPANY });
    expect(r).toEqual({ ajustada: false, motivo: "sem_mudanca" });
    expect(ticket.update).not.toHaveBeenCalled();
  });

  it("concluída com total zero e que ganhou valor depois: lança agora", async () => {
    mock(TicketValueHistory.findOne).mockResolvedValue(null);
    mock(Ticket.findOne).mockResolvedValue({ id: 300, value: 0 });
    const r = await AjustarVendaDaOsService({ serviceOrder: concluida(), companyId: COMPANY });
    expect(r).toEqual({ lancada: true, ticketId: 300, modo: "valor" });
    expect(SetKanbanValueService).toHaveBeenCalledWith(expect.objectContaining({ value: 450, serviceOrderId: 55 }));
  });

  it("O.S. concluída antes da regra existir não vira venda ao ser editada", async () => {
    mock(TicketValueHistory.findOne).mockResolvedValue(null);
    const r = await AjustarVendaDaOsService({
      serviceOrder: concluida({ closedAt: new Date("2026-10-20T15:00:00Z") }),
      companyId: COMPANY
    });
    expect(r).toEqual({ ajustada: false, motivo: "concluida_antes_da_regra" });
    expect(SetKanbanValueService).not.toHaveBeenCalled();
  });

  it("O.S. que não está concluída não mexe no card", async () => {
    const r = await AjustarVendaDaOsService({ serviceOrder: os({ status: "aprovado" }), companyId: COMPANY });
    expect(r).toEqual({ ajustada: false, motivo: "status" });
    expect(TicketValueHistory.findOne).not.toHaveBeenCalled();
  });
});
