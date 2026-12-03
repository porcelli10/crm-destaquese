// Models mockados por factory (não carrega o Sequelize real / sem banco).
// O serviço da O.S. ao agendar arrasta config/auth pelo import, que LANÇA sem
// JWT_SECRET — sem o mock a suíte nem carrega. Mesma razão dos outros mocks.
jest.mock("../../ServiceOrderServices/CriarOsAoAgendarService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
// A venda nova grava total e histórico numa transação; aqui a transação só
// roda o callback.
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (fn: any) => fn("trx")) }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketValueHistory", () => ({
  __esModule: true,
  default: { create: jest.fn().mockResolvedValue({}), findOne: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), destroy: jest.fn(), count: jest.fn().mockResolvedValue(0) }
}));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/colunaDoCard", () => ({
  cardNaColunaDeFechamento: jest.fn().mockResolvedValue(false)
}));
// Mesmo motivo do EmitTicketUpdate acima: ele fala com o socket, e o socket
// puxa a configuracao de JWT, que nao existe no ambiente de teste.
// O SetTicketKanbanColumnService passou a importar o UpdateTicketService (é ele
// que devolve o atendimento para a fila ao entrar na coluna Suporte), e o
// UpdateTicketService puxa `config/auth`, que LANÇA sem JWT_SECRET. Sem este
// mock a suíte nem CARREGA — não é um teste que falha, é o arquivo que não abre.
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../NotificarSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// Pelo mesmo motivo do EmitTicketUpdate acima: o registrador da linha do tempo
// fala com o socket, e o socket puxa a configuração de JWT — que não existe no
// ambiente de teste.
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// O envio da conversão à Meta tem teste próprio; aqui só não pode sair da caixa.
jest.mock("../../MetaAdsServices/SendTicketConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import SetKanbanValueService from "../SetKanbanValueService";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import Setting from "../../../models/Setting";
import Pipeline from "../../../models/Pipeline";
import TicketTag from "../../../models/TicketTag";
import TicketValueHistory from "../../../models/TicketValueHistory";
import sequelize from "../../../database";
import { cardNaColunaDeFechamento } from "../../../helpers/colunaDoCard";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 10;
const CLOSED_TAG = { id: 7, name: "Fechado", companyId: COMPANY };

const fakeTicket = (value: number) => {
  const t: any = { id: 123, companyId: COMPANY, value };
  t.update = jest.fn(async (data: any) => {
    Object.assign(t, data);
    return t;
  });
  return t;
};

describe("SetKanbanValueService — fechamento automático por valor", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: CLOSED_TAG.id });
    mock(Tag.findOne).mockResolvedValue(CLOSED_TAG);
    mock(Tag.findAll).mockResolvedValue([{ id: 5 }, { id: CLOSED_TAG.id }]);
    mock(TicketTag.findOne).mockResolvedValue(null);
    mock(TicketTag.create).mockResolvedValue({});
  });

  it("move para a coluna de fechamento quando o valor é lançado pela 1ª vez", async () => {
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 250.5
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 250.5, valueAt: expect.any(Date) });
    expect(res.movedToColumn).toEqual({ id: 7, name: "Fechado" });
    // saiu das outras colunas e entrou na de fechamento
    expect(TicketTag.destroy).toHaveBeenCalled();
    expect(TicketTag.create).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 123, tagId: CLOSED_TAG.id })
    );
    expect(RunEnterAutomationsService).toHaveBeenCalled();
  });

  it("corrigir um valor já lançado NÃO mexe na coluna", async () => {
    const ticket = fakeTicket(100);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 120
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 120, valueAt: expect.any(Date) });
    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("lançar valor com moverParaFechamento=false grava e deixa o card onde está", async () => {
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 1500,
      moverParaFechamento: false
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 1500, valueAt: expect.any(Date) });
    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
    expect(TicketTag.destroy).not.toHaveBeenCalled();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("valor zerado não move nada", async () => {
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 0
    });

    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("sem coluna configurada, só grava o valor", async () => {
    // Funil sem coluna de fechamento escolhida.
    mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: null });
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 300
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 300, valueAt: expect.any(Date) });
    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("coluna configurada que foi apagada não impede a gravação do valor", async () => {
    mock(Tag.findOne).mockResolvedValue(null);
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 300
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 300, valueAt: expect.any(Date) });
    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("card já na coluna de fechamento não redispara as automações", async () => {
    mock(TicketTag.findOne).mockResolvedValue({ ticketId: 123, tagId: CLOSED_TAG.id });
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 300
    });

    expect(res.movedToColumn).toEqual({ id: 7, name: "Fechado" });
    expect(TicketTag.create).not.toHaveBeenCalled();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  /*
   * Mais de uma coluna de fechamento (2026-10-12): card em "Serviço
   * finalizado" com papel 'closed' já é venda. Lançar o valor não o arrasta
   * para a coluna marcada no funil.
   */
  it("card já em OUTRA coluna de fechamento não é movido", async () => {
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);
    mock(TicketTag.count).mockResolvedValue(0);
    mock(cardNaColunaDeFechamento).mockResolvedValue(true);

    const res = await SetKanbanValueService({ ticketId: 123, companyId: COMPANY, value: 300 });

    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });
});

describe("SetKanbanValueService — nova venda no mesmo card", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(sequelize.transaction).mockImplementation(async (fn: any) => fn("trx"));
    mock(TicketValueHistory.create).mockResolvedValue({});
  });

  it("soma ao total e grava a venda nova com a data dela", async () => {
    const ticket = fakeTicket(290);
    ticket.valueAt = new Date("2026-10-10T15:00:00Z");
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 188,
      novaVenda: true,
      valueDate: "2026-11-02",
      actionUserId: 4
    });

    // o card guarda o total; a data do card continua a da primeira venda
    expect(ticket.update).toHaveBeenCalledWith(
      { value: 478, valueAt: new Date("2026-10-10T15:00:00Z") },
      { transaction: "trx" }
    );
    expect(TicketValueHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 123,
        value: 478,
        previousValue: 290,
        isAdditionalSale: true,
        userId: 4,
        valueDate: new Date("2026-11-02T12:00:00-03:00")
      }),
      { transaction: "trx" }
    );
    // nunca move o card
    expect(res.movedToColumn).toBeNull();
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("valor zerado como venda nova é recusado e nada é gravado", async () => {
    const ticket = fakeTicket(290);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const erro = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 0,
      novaVenda: true
    }).catch(e => e);

    expect(erro).toBeDefined();
    expect(erro.statusCode).toBe(400);
    expect(ticket.update).not.toHaveBeenCalled();
    expect(TicketValueHistory.create).not.toHaveBeenCalled();
  });

  it("num card sem valor, a venda nova é o primeiro lançamento comum", async () => {
    const ticket = fakeTicket(0);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 300,
      novaVenda: true,
      moverParaFechamento: false
    });

    expect(ticket.update).toHaveBeenCalledWith({ value: 300, valueAt: expect.any(Date) });
    expect(TicketValueHistory.create).toHaveBeenCalledWith(
      expect.not.objectContaining({ isAdditionalSale: true })
    );
  });
});

describe("SetKanbanValueService — valor vindo da O.S. concluída", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(sequelize.transaction).mockImplementation(async (fn: any) => fn("trx"));
    mock(TicketValueHistory.create).mockResolvedValue({});
    mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: CLOSED_TAG.id });
    mock(Tag.findOne).mockResolvedValue(CLOSED_TAG);
    mock(Tag.findAll).mockResolvedValue([{ id: 5 }, { id: CLOSED_TAG.id }]);
    mock(TicketTag.findOne).mockResolvedValue(null);
    mock(TicketTag.count).mockResolvedValue(0);
    mock(TicketTag.create).mockResolvedValue({});
    mock(cardNaColunaDeFechamento).mockResolvedValue(false);
  });

  it("substitui o orçamento, grava a O.S. na linha (a trava) e FECHA o card", async () => {
    const ticket = fakeTicket(400);
    mock(Ticket.findOne).mockResolvedValue(ticket);

    const res = await SetKanbanValueService({
      ticketId: 123,
      companyId: COMPANY,
      value: 450,
      forcarFechamento: true,
      serviceOrderId: 55,
      valueDate: new Date().toISOString()
    });

    expect(TicketValueHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({ serviceOrderId: 55, value: 450, previousValue: 400, isAdditionalSale: false }),
      { transaction: "trx" }
    );
    expect(res.movedToColumn).toEqual({ id: 7, name: "Fechado" });
  });
});
