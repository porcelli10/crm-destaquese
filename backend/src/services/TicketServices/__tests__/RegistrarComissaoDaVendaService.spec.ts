/*
 * O que congela e o que não: na primeira vez que o card é venda, o % e o
 * beneficiário são fotografados; o valor da comissão acompanha o `value`.
 * Card que deixa de ser venda tem os três campos limpos. Nunca lança.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../services/SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/KanbanClosedColumn", () => ({
  __esModule: true,
  getClosedTagId: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  __esModule: true,
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() }
}));

import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import User from "../../../models/User";
import ListSettingsServiceOne from "../../../services/SettingServices/ListSettingsServiceOne";
import { getClosedTagId } from "../../../helpers/KanbanClosedColumn";
import RegistrarComissaoDaVendaService from "../RegistrarComissaoDaVendaService";

const mock = (fn: any) => fn as jest.Mock;

const ticketDe = (dados: Record<string, any>) => ({
  id: 42,
  value: "10000.00",
  pipelineId: null,
  userId: null,
  commissionRate: null,
  commissionAmount: null,
  commissionUserId: null,
  update: jest.fn(),
  ...dados
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(getClosedTagId).mockResolvedValue(227);
  mock(TicketTag.count).mockResolvedValue(1);
  mock(ListSettingsServiceOne).mockResolvedValue({ value: "5" });
  mock(User.findOne).mockResolvedValue(null);
});

const rodar = (actionUserId?: number | null) =>
  RegistrarComissaoDaVendaService({ ticketId: 42, companyId: 1, actionUserId });

/*
 * Quem leva a comissão é QUEM FECHOU (2026-09-25).
 *
 * Era o dono do atendimento, e ele é nulo em quem trabalha pelo Kanban:
 * `Tickets.userId` só é preenchido por quem ACEITA o atendimento no painel, e
 * arrastar o card não atribui dono. Medido na produção: 33 dos 54 cards com
 * valor da base estão sem dono, e 13 de 13 na empresa que estava vendendo.
 */
describe("quem é o beneficiário congelado", () => {
  it("é quem fechou a venda, mesmo sem dono no atendimento", async () => {
    const t = ticketDe({ userId: null });
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(User.findOne).mockResolvedValue({ id: 3, commissionRate: "10" });

    const r = await rodar(3);

    expect(r?.commissionUserId).toBe(3);
    // E o % lido é o DELE, não o do dono do atendimento.
    expect(User.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3, companyId: 1 } })
    );
  });

  it("quem fechou vence o dono do atendimento", async () => {
    const t = ticketDe({ userId: 7 });
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar(3);

    expect(r?.commissionUserId).toBe(3);
  });

  it("sem pessoa por trás (API externa, automação), vale o dono", async () => {
    const t = ticketDe({ userId: 7 });
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar(null);

    expect(r?.commissionUserId).toBe(7);
  });

  it("não REESCREVE o beneficiário já congelado", async () => {
    // A fotografia é deliberada: outra pessoa mexendo no card depois não pode
    // levar a comissão de quem vendeu.
    const t = ticketDe({ commissionRate: "5", commissionAmount: "500", commissionUserId: 9 });
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar(3);

    expect(r?.commissionUserId).toBe(9);
    expect(t.update).not.toHaveBeenCalled();
  });
});

describe("a primeira vez como venda", () => {
  it("sem dono, congela o % padrão da empresa e o beneficiário nulo", async () => {
    const t = ticketDe({});
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar();

    expect(r).toEqual({
      venda: true,
      commissionRate: 5,
      commissionAmount: 500,
      commissionUserId: null
    });
    expect(t.update).toHaveBeenCalledWith(
      { commissionRate: 5, commissionAmount: 500, commissionUserId: null },
      { silent: true }
    );
  });

  it("com dono, o % do atendente vence o da empresa e o dono é o beneficiário", async () => {
    const t = ticketDe({ userId: 7 });
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(User.findOne).mockResolvedValue({ id: 7, commissionRate: "12.50" });

    const r = await rodar();

    expect(r?.commissionRate).toBe(12.5);
    expect(r?.commissionAmount).toBe(1250);
    expect(r?.commissionUserId).toBe(7);
    // O atendente é procurado NA EMPRESA: um id solto não pode trazer o % de
    // alguém de outro cliente do CRM.
    expect(User.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 7, companyId: 1 } })
    );
  });

  it("sem % em lugar nenhum, não grava nada — e não inventa zero", async () => {
    const t = ticketDe({});
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(ListSettingsServiceOne).mockResolvedValue(undefined);

    const r = await rodar();

    expect(r).toEqual({
      venda: true,
      commissionRate: null,
      commissionAmount: null,
      commissionUserId: null
    });
    expect(t.update).not.toHaveBeenCalled();
  });
});

describe("a venda que já tem comissão", () => {
  it("mudar o % do atendente depois NÃO reescreve a venda", async () => {
    const t = ticketDe({
      userId: 7,
      commissionRate: "10.00",
      commissionAmount: "1000.00",
      commissionUserId: 7
    });
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(User.findOne).mockResolvedValue({ id: 7, commissionRate: "50.00" });

    const r = await rodar();

    expect(r?.commissionRate).toBe(10);
    expect(User.findOne).not.toHaveBeenCalled();
    expect(t.update).not.toHaveBeenCalled();
  });

  it("corrigir o VALOR do card refaz a comissão com o % congelado", async () => {
    const t = ticketDe({
      value: "20000.00",
      commissionRate: "10.00",
      commissionAmount: "1000.00",
      commissionUserId: 7
    });
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar();

    expect(r?.commissionAmount).toBe(2000);
    expect(t.update).toHaveBeenCalledWith(
      { commissionRate: 10, commissionAmount: 2000, commissionUserId: 7 },
      { silent: true }
    );
  });

  it("trocar o dono do atendimento depois não troca o beneficiário", async () => {
    const t = ticketDe({
      userId: 9,
      commissionRate: "10.00",
      commissionAmount: "1000.00",
      commissionUserId: 7
    });
    mock(Ticket.findOne).mockResolvedValue(t);

    const r = await rodar();

    expect(r?.commissionUserId).toBe(7);
    expect(t.update).not.toHaveBeenCalled();
  });
});

describe("deixar de ser venda", () => {
  it("saiu da coluna de fechamento: limpa os três campos", async () => {
    const t = ticketDe({
      commissionRate: "10.00",
      commissionAmount: "1000.00",
      commissionUserId: 7
    });
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(TicketTag.count).mockResolvedValue(0);

    const r = await rodar();

    expect(r?.venda).toBe(false);
    expect(t.update).toHaveBeenCalledWith(
      { commissionRate: null, commissionAmount: null, commissionUserId: null },
      { silent: true }
    );
  });

  it("valor zerado: idem, e sem consultar a coluna", async () => {
    const t = ticketDe({
      value: "0",
      commissionRate: "10.00",
      commissionAmount: "1000.00",
      commissionUserId: 7
    });
    mock(Ticket.findOne).mockResolvedValue(t);

    await rodar();

    expect(getClosedTagId).not.toHaveBeenCalled();
    expect(t.update).toHaveBeenCalled();
  });

  it("card que nunca foi venda e não tem comissão: não escreve nada", async () => {
    const t = ticketDe({});
    mock(Ticket.findOne).mockResolvedValue(t);
    mock(TicketTag.count).mockResolvedValue(0);

    await rodar();

    expect(t.update).not.toHaveBeenCalled();
  });
});

describe("robustez", () => {
  it("o ticket é procurado NA EMPRESA", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);
    const r = await rodar();
    expect(r).toBeNull();
    expect(Ticket.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 42, companyId: 1 } })
    );
  });

  it("NUNCA lança — roda no meio do arrastar do card", async () => {
    mock(Ticket.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(rodar()).resolves.toBeNull();
  });
});
