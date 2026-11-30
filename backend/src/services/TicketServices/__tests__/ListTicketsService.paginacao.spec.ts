jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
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
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ListTicketsService from "../ListTicketsService";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import Tag from "../../../models/Tag";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;

/** Um ticket como o Sequelize devolve: o que a tela lê passa por `setDataValue`. */
const ticketFalso = (id: number) => {
  const dados: any = { id, setDataValue: jest.fn((k, v) => (dados[k] = v)) };
  return dados;
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(Tag.findAll).mockResolvedValue([]);
});

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: 1,
    queueIds: [],
    ...extra
  } as any);

const consultaPrincipal = () => mock(Ticket.findAndCountAll).mock.calls[0][0];

describe("a página tem de vir com 40 ATENDIMENTOS", () => {
  /*
   * A regressão que este arquivo existe para impedir, e ela é cara.
   *
   * `tags` é um `belongsToMany`. Com `subQuery: false`, o `limit: 40` cai
   * sobre as LINHAS DO JOIN: na IBTECH, com 2,35 etiquetas por atendimento,
   * as 40 linhas viravam 13 cards. O `hasMore` compara o offset (que anda de
   * 40 em 40) com o que chegou (13), então na quarta página a lista se
   * declarava COMPLETA — um atendente com 127 abertos rolava até 46 e os
   * outros 81 não existiam para a tela.
   *
   * Os outros includes são `belongsTo` e não multiplicam nada.
   */
  it("as etiquetas NÃO entram no include principal", async () => {
    await listar({ status: "open" });

    const includes: any[] = consultaPrincipal().include;
    expect(includes.find(i => i.as === "tags")).toBeUndefined();
    // os que não multiplicam continuam onde estavam
    expect(includes.find(i => i.as === "contact")).toBeDefined();
    expect(includes.find(i => i.as === "whatsapp")).toBeDefined();
  });

  it("o limit continua sendo 40, e por atendimento", async () => {
    await listar({ status: "open" });

    expect(consultaPrincipal().limit).toBe(40);
    // `distinct` é o que faz o `count` contar atendimentos, não linhas.
    expect(consultaPrincipal().distinct).toBe(true);
  });
});

describe("as etiquetas voltam pelo caminho novo", () => {
  it("cada atendimento recebe as suas", async () => {
    const a = ticketFalso(10);
    const b = ticketFalso(11);
    mock(Ticket.findAndCountAll).mockResolvedValue({ count: 2, rows: [a, b] });
    mock(TicketTag.findAll).mockResolvedValue([
      { ticketId: 10, tagId: 1 },
      { ticketId: 10, tagId: 2 },
      { ticketId: 11, tagId: 2 }
    ]);
    mock(Tag.findAll).mockResolvedValue([
      { id: 1, name: "Suporte", color: "#f00" },
      { id: 2, name: "Lead Quente", color: "#0f0" }
    ]);

    await listar({ status: "open" });

    expect(a.setDataValue).toHaveBeenCalledWith("tags", [
      { id: 1, name: "Suporte", color: "#f00" },
      { id: 2, name: "Lead Quente", color: "#0f0" }
    ]);
    expect(b.setDataValue).toHaveBeenCalledWith("tags", [
      { id: 2, name: "Lead Quente", color: "#0f0" }
    ]);
  });

  /*
   * Atendimento sem etiqueta precisa receber uma lista VAZIA, não ficar sem o
   * campo: o card faz `ticket.tags.map(...)`.
   */
  it("sem etiqueta é lista vazia, nunca campo ausente", async () => {
    const a = ticketFalso(10);
    mock(Ticket.findAndCountAll).mockResolvedValue({ count: 1, rows: [a] });

    await listar({ status: "open" });

    expect(a.setDataValue).toHaveBeenCalledWith("tags", []);
  });

  it("página vazia não consulta etiqueta nenhuma", async () => {
    await listar({ status: "open" });

    expect(TicketTag.findAll).not.toHaveBeenCalled();
    expect(Tag.findAll).not.toHaveBeenCalled();
  });
});
