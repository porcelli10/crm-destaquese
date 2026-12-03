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
import { recorteDoAtendente } from "../../../helpers/recorteDoAtendente";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21; // a Ritech, onde a queixa apareceu
const EU = 7;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(TicketTag.findAll).mockResolvedValue([]);
});

const listar = (extra: any = {}) =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: EU,
    queueIds: [],
    ...extra
  } as any);

const where = (): any => mock(Ticket.findAndCountAll).mock.calls[0][0].where;

describe("atendimento sem dono aparece para todos", () => {
  /*
   * A queixa da Ritech: quem responde pelo celular faz o ticket virar `open`
   * pelo eco da Coexistência, que NÃO traz identidade. Sem dono, ele não era
   * "meu" nem "pendente" — e sumia da tela de todo mundo. Eram 86 lá e 2.763
   * na base inteira, medidos em 2026-09-01.
   */
  it("o recorte base aceita `userId` nulo", async () => {
    await listar();

    const ou = where()[Op.or];
    expect(ou.slice(0, 3)).toEqual([
      { userId: EU },
      { userId: null },
      { status: "pending" }
    ]);
    // O 4º é "onde sou participante" (2026-12-04).
    expect(ou[3].id[Op.in].val).toContain(`"userId" = ${EU}`);
  });

  /*
   * O que NÃO pode ter afrouxado: o atendimento de OUTRA pessoa. Ele só
   * aparece com o "Mostrar todos", que é `tickets-manager:showall` e só o
   * admin tem. Sem esta condição, a correção viraria vazamento de conversa
   * entre atendentes.
   */
  it("continua sem devolver o atendimento de outra pessoa", async () => {
    await listar();

    const ou = where()[Op.or];
    const cobreOutroDono = ou.some(
      (c: any) =>
        c.userId !== undefined && c.userId !== EU && c.userId !== null
    );

    expect(cobreOutroDono).toBe(false);
  });

  it('com "Mostrar todos" ligado, o recorte sai inteiro', async () => {
    await listar({ showAll: "true" });

    expect(where()[Op.or]).toBeUndefined();
  });

  /*
   * Filtrar por atendente é uma pergunta diferente ("o que está com o
   * Fulano?"), e o recorte base sairia atrapalhando: ele devolveria também os
   * pendentes e os sem dono, que não são de ninguém.
   */
  it("filtrando por atendente, o recorte base também sai", async () => {
    await listar({ users: [9] });

    expect(where()[Op.or]).toBeUndefined();
  });

  /*
   * A régua tem UMA implementação, compartilhada com o Kanban — lá ela estava
   * escrita em dois lugares além deste. Corrigir a lista e esquecer o quadro
   * faria o mesmo atendimento aparecer num e sumir no outro.
   */
  it("a lista usa exatamente o helper compartilhado", async () => {
    await listar();

    expect(where()[Op.or]).toEqual(recorteDoAtendente(EU)[Op.or]);
  });
});
