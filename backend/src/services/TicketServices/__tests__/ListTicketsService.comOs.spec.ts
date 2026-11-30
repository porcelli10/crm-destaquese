jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
// Sem conexão padrão: o recorte por conexão do atendente não entra.
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../ServiceOrderServices/OsEmAndamentoPorContatoService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import { Op } from "sequelize";

import ListTicketsService from "../ListTicketsService";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import Message from "../../../models/Message";
import OsEmAndamentoPorContatoService from "../../ServiceOrderServices/OsEmAndamentoPorContatoService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 19;

const ticketFalso = (id: number, contactId: number | null) => {
  const calculados: Record<string, any> = {};
  return {
    id,
    contactId,
    whatsapp: null,
    setDataValue: (chave: string, valor: any) => {
      calculados[chave] = valor;
    },
    calculados
  };
};

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: 1,
    queueIds: [],
    showAll: "true",
    ...extra
  } as any);

/** O `where` com que a consulta principal foi montada. */
const where = (): any => mock(Ticket.findAndCountAll).mock.calls[0][0].where;

/** Os literais de SQL cru empilhados em `Op.and`. */
const literaisE = (): string[] =>
  (where()[Op.and] || [])
    .map((c: any) => c && c.val)
    .filter((v: any) => typeof v === "string");

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(Message.findAll).mockResolvedValue([]);
  mock(OsEmAndamentoPorContatoService).mockResolvedValue(new Map());
});

describe("filtro Com O.S.", () => {
  it("sem o filtro, não empilha condição de O.S.", async () => {
    await listar();

    expect(literaisE().some(v => v.includes("ServiceOrders"))).toBe(false);
  });

  /*
   * Olha a STRING que chega ao driver: a lista de status entra em SQL cru, e
   * as duas quebras de SQL cru deste projeto não apareceram no tsc nem em
   * teste com model mockado.
   */
  it("com o filtro, exige O.S. em andamento pelo CONTATO, na empresa do token", async () => {
    await listar({ comOs: "true" });

    const [sql] = literaisE().filter(v => v.includes("ServiceOrders"));
    expect(sql).toBeDefined();
    expect(sql).toContain('"Ticket"."contactId" IN (SELECT "contactId" FROM "ServiceOrders"');
    expect(sql).toContain(`"companyId" = ${EMPRESA}`);
    expect(sql).toContain('"contactId" IS NOT NULL');
    expect(sql).toContain(`"status" NOT IN ('concluido', 'reprovado', 'sem_reparo')`);
  });

  it("só o \"true\" dito com todas as letras liga o filtro", async () => {
    await listar({ comOs: "false" });

    expect(literaisE().some(v => v.includes("ServiceOrders"))).toBe(false);
  });

  it("empilha em Op.and, sem substituir o recorte base", async () => {
    await listar({ comOs: "true", whatsapps: [33] });

    expect(where().companyId).toBe(EMPRESA);
    expect(
      (where()[Op.and] || []).find((c: any) => c && c.whatsappId !== undefined)
    ).toEqual({ whatsappId: { [Op.in]: [33] } });
    expect(literaisE().some(v => v.includes("ServiceOrders"))).toBe(true);
  });
});

describe("a O.S. em andamento no card", () => {
  it("pendura `serviceOrder` em cada ticket, por contato, numa consulta em lote", async () => {
    const a = ticketFalso(1, 100);
    const b = ticketFalso(2, 200);
    const semContato = ticketFalso(3, null);
    mock(Ticket.findAndCountAll).mockResolvedValue({
      count: 3,
      rows: [a, b, semContato]
    });
    const resumo = { id: 9, number: 12, status: "orcamento", emAndamento: 1 };
    mock(OsEmAndamentoPorContatoService).mockResolvedValue(
      new Map([[100, resumo]])
    );

    await listar();

    expect(OsEmAndamentoPorContatoService).toHaveBeenCalledTimes(1);
    expect(OsEmAndamentoPorContatoService).toHaveBeenCalledWith(EMPRESA, [
      100,
      200
    ]);
    expect(a.calculados.serviceOrder).toBe(resumo);
    expect(b.calculados.serviceOrder).toBeNull();
    expect(semContato.calculados.serviceOrder).toBeNull();
  });

  it("página vazia não consulta O.S.", async () => {
    await listar();

    expect(OsEmAndamentoPorContatoService).not.toHaveBeenCalled();
  });
});
