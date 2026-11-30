jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: {} }));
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

import { Op } from "sequelize";

import ListTicketsService from "../ListTicketsService";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;

const SUPORTE = 414;
const IA_LIBERADA = 481;
const IA_PAUSADA = 482;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(TicketTag.findAll).mockResolvedValue([]);
});

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: 33,
    userId: 1,
    queueIds: [],
    ...extra
  } as any);

const where = (): any => mock(Ticket.findAndCountAll).mock.calls[0][0].where;
const condicoesE = (): any[] => where()[Op.and] || [];

/** As subconsultas de etiqueta são `literal`; o SQL fica em `.val`. */
const sqlsDeEtiqueta = (): string[] =>
  condicoesE()
    .map(c => c && c.val)
    .filter(v => typeof v === "string" && v.includes("TicketTags"));

const subconsulta = (ids: number[]) =>
  `"Ticket"."id" IN (SELECT "ticketId" FROM "TicketTags" WHERE "tagId" IN (${ids.join(
    ","
  )}))`;

describe("filtro por etiqueta", () => {
  it("sem etiquetas, não restringe nada", async () => {
    await listar({ tags: [], anyTags: [] });

    expect(sqlsDeEtiqueta()).toEqual([]);
    expect(where().id).toBeUndefined();
  });

  it("`tags` (a aba Suporte) vira subconsulta em TicketTags", async () => {
    await listar({ tags: [SUPORTE] });

    expect(sqlsDeEtiqueta()).toEqual([subconsulta([SUPORTE])]);
  });

  // `tags` é "tem TODAS": uma subconsulta por etiqueta, em E.
  it("`tags` com duas etiquetas exige as duas", async () => {
    await listar({ tags: [SUPORTE, IA_LIBERADA] });

    expect(sqlsDeEtiqueta()).toEqual([
      subconsulta([SUPORTE]),
      subconsulta([IA_LIBERADA])
    ]);
  });

  /*
   * O seletor da faixa é "qualquer uma": marcar IA Liberada e IA Pausada —
   * dois estados excludentes — com E devolvia lista vazia.
   */
  it("`anyTags` com duas etiquetas devolve QUALQUER UMA (um IN só)", async () => {
    await listar({ anyTags: [IA_LIBERADA, IA_PAUSADA] });

    expect(sqlsDeEtiqueta()).toEqual([subconsulta([IA_LIBERADA, IA_PAUSADA])]);
  });

  // Aba Suporte com o seletor preenchido: tem Suporte E (tem A ou B).
  it("`tags` e `anyTags` juntos convivem no mesmo Op.and", async () => {
    await listar({ tags: [SUPORTE], anyTags: [IA_LIBERADA, IA_PAUSADA] });

    expect(sqlsDeEtiqueta()).toEqual([
      subconsulta([SUPORTE]),
      subconsulta([IA_LIBERADA, IA_PAUSADA])
    ]);
  });

  it("não faz um findAll por etiqueta para trazer os ids ao Node", async () => {
    await listar({ tags: [SUPORTE], anyTags: [IA_LIBERADA, IA_PAUSADA] });

    expect(TicketTag.findAll).not.toHaveBeenCalled();
  });

  // O id entra em SQL cru: o que não é inteiro positivo cai fora antes.
  it("descarta o que não é id inteiro positivo", async () => {
    await listar({ anyTags: ["481", "abc", -1, "1; DROP TABLE x"] as any });

    expect(sqlsDeEtiqueta()).toEqual([subconsulta([IA_LIBERADA])]);
  });

  it("só lixo na lista é o mesmo que lista vazia", async () => {
    await listar({ anyTags: ["abc"] as any });

    expect(sqlsDeEtiqueta()).toEqual([]);
  });

  // Etiqueta + atendente empilham em Op.and: antes os dois sobrescreviam `id`.
  it("convive com o filtro de atendente no mesmo Op.and", async () => {
    await listar({ anyTags: [IA_LIBERADA], users: [7] });

    expect(sqlsDeEtiqueta()).toHaveLength(1);
    expect(condicoesE().find(c => c && c.userId)).toEqual({
      userId: { [Op.in]: [7] }
    });
  });
});
