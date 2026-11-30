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

const EMPRESA = 9;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(TicketTag.findAll).mockResolvedValue([]);
});

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: 1,
    queueIds: [],
    ...extra
  } as any);

/** O `where` com que a consulta principal foi montada. */
const where = (): any => mock(Ticket.findAndCountAll).mock.calls[0][0].where;

/** As condições empilhadas em `Op.and` (exclusão por etiqueta, atendente...). */
const condicoesE = (): any[] => where()[Op.and] || [];

const condicaoDeAtendente = () =>
  condicoesE().find(c => c && c.userId !== undefined);

describe("filtro por atendente", () => {
  /*
   * A regressão que este arquivo existe para impedir.
   *
   * Era uma INTERSEÇÃO dos tickets de cada atendente. Um ticket tem UM dono,
   * então os conjuntos são disjuntos por definição e dois atendentes davam
   * sempre lista vazia. Como o filtro só existia dentro da aba de Busca, quase
   * ninguém marcava mais de um e o defeito passou despercebido.
   */
  it("dois atendentes é OU, não E", async () => {
    await listar({ users: [7, 8] });

    expect(condicaoDeAtendente()).toEqual({ userId: { [Op.in]: [7, 8] } });
  });

  it("um atendente também passa pelo mesmo caminho", async () => {
    await listar({ users: [7] });

    expect(condicaoDeAtendente()).toEqual({ userId: { [Op.in]: [7] } });
  });

  it("sem atendente escolhido, não acrescenta condição nenhuma", async () => {
    await listar({ users: [] });

    expect(condicaoDeAtendente()).toBeUndefined();
  });

  /*
   * A implementação antiga fazia um `findAll` POR atendente, sem `companyId` e
   * sem `attributes`: trazia a linha inteira de todos os tickets daquele
   * usuário em QUALQUER empresa para dentro do Node, só para extrair ids.
   */
  it("não faz consulta extra para montar o filtro", async () => {
    await listar({ users: [7, 8] });

    expect(Ticket.findAll).not.toHaveBeenCalled();
  });

  it("a empresa continua no where", async () => {
    await listar({ users: [7] });

    expect(where().companyId).toBe(EMPRESA);
  });
});

describe("convivência com os outros filtros", () => {
  /*
   * Antes os dois escreviam na MESMA chave `id`, então o último a rodar apagava
   * o anterior: etiqueta + atendente juntos devolviam o resultado de um só.
   * Agora a exclusão por etiqueta empilha em `Op.and` e o atendente também.
   */
  it("exclusão por etiqueta e atendente coexistem", async () => {
    mock(TicketTag.findAll).mockResolvedValue([
      { ticketId: 100 },
      { ticketId: 101 }
    ]);

    await listar({ users: [7], excludeTags: [3] });

    expect(condicaoDeAtendente()).toEqual({ userId: { [Op.in]: [7] } });

    const exclusao = condicoesE().find(c => c && c.id !== undefined);
    expect(exclusao.id[Op.notIn]).toEqual([100, 101]);
  });

  /*
   * Este teste já afirmou o CONTRÁRIO ("não apaga o recorte base"), e o que
   * ele guardava era o defeito: o recorte é "meus atendimentos OU os
   * pendentes", e `(userId = eu OU status = pending) AND userId = 7` não casa
   * com nenhum atendimento ABERTO de outra pessoa — o ticket não é meu e não
   * está pendente. Escolher alguém na aba Equipe devolvia lista vazia sempre,
   * e só parecia funcionar com o "Mostrar todos" ligado, que era quem tirava
   * o recorte do caminho.
   *
   * Pedir "os do fulano" é o mesmo tipo de pedido que "todos": substitui.
   */
  it("filtrar por atendente substitui o recorte base", async () => {
    await listar({ users: [7], status: "open" });

    expect(where()[Op.or]).toBeUndefined();
    expect(condicaoDeAtendente()).toEqual({ userId: { [Op.in]: [7] } });
  });

  it("sem atendente escolhido, o recorte base continua valendo", async () => {
    await listar({ status: "open" });

    expect(where()[Op.or]).toBeDefined();
  });
});
