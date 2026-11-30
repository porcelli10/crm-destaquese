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
jest.mock("../IdsDaBuscaDeAtendimentos", () => ({
  __esModule: true,
  default: jest.fn()
}));

import { Op } from "sequelize";

import ListTicketsService from "../ListTicketsService";
import IdsDaBuscaDeAtendimentos from "../IdsDaBuscaDeAtendimentos";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(IdsDaBuscaDeAtendimentos).mockResolvedValue({
    contactIds: [101, 102],
    ticketIds: [9001],
    corpoCortado: false
  });
});

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: 1,
    queueIds: [],
    ...extra
  } as any);

const consulta = () => mock(Ticket.findAndCountAll).mock.calls[0][0];

describe("o JOIN de mensagens SAIU da consulta paginada", () => {
  /*
   * É a correção que importa. `Message` é `hasMany`, e com `subQuery: false` o
   * `limit: 40` caía sobre as LINHAS DO JOIN: um atendimento com cinco
   * mensagens contendo o termo ocupava cinco vagas.
   *
   * Medido na produção em 2026-09-10, buscando "maria" na IBTECH: a API
   * devolveu 15 cards com `count: 251` — e como o `offset` anda de 40 em 40,
   * ~25 atendimentos por página eram pulados em silêncio. É isso que se lia
   * como "a busca não acha o contato".
   */
  it("nenhum include de Message quando há busca", async () => {
    await listar({ searchParam: "maria" });

    const aliases = consulta().include.map((i: any) => i.as);

    expect(aliases).toEqual(["contact", "queue", "user", "whatsapp"]);
    expect(aliases).not.toContain("messages");
  });

  it("o limite continua sendo 40 ATENDIMENTOS", async () => {
    await listar({ searchParam: "maria" });

    expect(consulta().limit).toBe(40);
  });
});

describe("o recorte da busca empilha, não substitui", () => {
  it("entra em Op.and, com contato OU ticket", async () => {
    await listar({ searchParam: "maria" });

    const and = consulta().where[Op.and];
    const alternativas = and[and.length - 1][Op.or];

    expect(alternativas).toEqual([
      { contactId: { [Op.in]: [101, 102] } },
      { id: { [Op.in]: [9001] } }
    ]);
  });

  it("NÃO sobrescreve o Op.or do recorte 'meus OU pendentes'", async () => {
    /*
     * A busca antiga fazia `[Op.or]: [...]` na raiz, apagando o recorte base do
     * atendente — ou seja, buscar ALARGAVA o que um atendente comum enxergava.
     * Aqui `showAll` fica de fora de propósito, para o recorte existir.
     */
    await listar({ searchParam: "maria", userId: 7 });

    const where = consulta().where;

    // O recorte base continua na raiz, intacto.
    expect(where[Op.or]).toBeDefined();
    // E a busca vive no Op.and, ao lado.
    expect(where[Op.and]).toBeDefined();
  });

  it("convive com a exclusão por etiqueta, que também usa Op.and", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ ticketId: 555 }]);

    await listar({ searchParam: "maria", excludeTags: [1] });

    const and = consulta().where[Op.and];

    expect(and).toHaveLength(2);

    /*
     * A leitura é pelas chaves `Op.*`, não por `JSON.stringify`: elas são
     * Symbol, e o stringify as descarta silenciosamente — a primeira versão
     * deste teste falhou por isso, com o código certo.
     */
    const exclusao = and.find((c: any) => c.id && c.id[Op.notIn]);
    const busca = and.find((c: any) => c[Op.or]);

    expect(exclusao.id[Op.notIn]).toEqual([555]);
    expect(busca[Op.or]).toHaveLength(2);
  });
});

describe("quando nada casa", () => {
  it("a condição é IMPOSSÍVEL, não a lista inteira", async () => {
    // Sem isso o `where` ficaria sem o recorte da busca e a tela mostraria tudo
    // como se o termo não existisse — o pior resultado para quem acabou de
    // digitar.
    mock(IdsDaBuscaDeAtendimentos).mockResolvedValue({
      contactIds: [],
      ticketIds: [],
      corpoCortado: false
    });

    await listar({ searchParam: "xyzabc" });

    const and = consulta().where[Op.and];

    expect(and[and.length - 1]).toEqual({ id: null });
  });
});

describe("a ordem põe o CONTATO na frente", () => {
  it("CASE nos ids do contato, depois updatedAt", async () => {
    /*
     * Sem isto a ordem é só `updatedAt DESC`, e o corpo casa muito mais que o
     * nome (222 contra 64 no mesmo teste): buscando "maria", o primeiro card era
     * "Marinheira Das Águas".
     */
    await listar({ searchParam: "maria" });

    const order = consulta().order;

    expect(order).toHaveLength(2);
    expect(String(order[0][0].val)).toContain('"Ticket"."contactId" IN (101,102)');
    expect(order[0][1]).toBe("ASC");
    expect(order[1]).toEqual(["updatedAt", "DESC"]);
  });

  it("sem contato casado, a ordem volta a ser só updatedAt", async () => {
    // `IN ()` vazio é erro de sintaxe no Postgres.
    mock(IdsDaBuscaDeAtendimentos).mockResolvedValue({
      contactIds: [],
      ticketIds: [9001],
      corpoCortado: false
    });

    await listar({ searchParam: "maria" });

    expect(consulta().order).toEqual([["updatedAt", "DESC"]]);
  });

  it("sem busca nenhuma, nada muda na ordem", async () => {
    await listar({});

    expect(consulta().order).toEqual([["updatedAt", "DESC"]]);
    expect(IdsDaBuscaDeAtendimentos).not.toHaveBeenCalled();
  });
});

describe("termo em branco não é busca", () => {
  it("espaço não dispara a resolução de ids", async () => {
    await listar({ searchParam: "   " });

    expect(IdsDaBuscaDeAtendimentos).not.toHaveBeenCalled();
    expect(consulta().where[Op.and]).toBeUndefined();
  });

  it("o termo vai aparado para o resolvedor", async () => {
    await listar({ searchParam: "  maria  " });

    expect(IdsDaBuscaDeAtendimentos).toHaveBeenCalledWith({
      companyId: EMPRESA,
      termo: "maria"
    });
  });
});
