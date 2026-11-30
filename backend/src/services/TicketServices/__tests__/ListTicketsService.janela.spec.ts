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

describe("filtro Janela", () => {
  it("sem o filtro ou com valor desconhecido, não empilha condição de janela", async () => {
    await listar();
    await listar({ janela: "todas" });

    mock(Ticket.findAndCountAll).mock.calls.forEach((c: any) =>
      expect(
        (c[0].where[Op.and] || []).some(
          (x: any) => x && typeof x.val === "string" && x.val.includes("Messages")
        )
      ).toBe(false)
    );
  });

  it.each(["aberta", "acabando", "fechada"])(
    "janela=%s empilha a condição, escopada pela empresa do token",
    async janela => {
      await listar({ janela });

      const [sql] = literaisE().filter(v => v.includes("Messages"));
      expect(sql).toBeDefined();
      expect(sql).toContain(`m."companyId" = ${EMPRESA}`);
      expect(sql).toContain(`w."channel" = 'official'`);
    }
  );

  it("empilha em Op.and, sem substituir o recorte base", async () => {
    await listar({ janela: "fechada", whatsapps: [33] });

    expect(where().companyId).toBe(EMPRESA);
    expect(
      (where()[Op.and] || []).find((c: any) => c && c.whatsappId !== undefined)
    ).toEqual({ whatsappId: { [Op.in]: [33] } });
    expect(literaisE().some(v => v.includes("Messages"))).toBe(true);
  });
});
