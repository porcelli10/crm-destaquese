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
import User from "../../../models/User";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21; // a Ritech, a única com duas conexões
const VAREJO = 33;
const ATACADO = 34;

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

/** As condições empilhadas em `Op.and` (etiqueta, atendente, conexão...). */
const condicoesE = (): any[] => where()[Op.and] || [];

const condicaoDeConexao = () =>
  condicoesE().find(c => c && c.whatsappId !== undefined);

describe("filtro por conexão", () => {
  it("sem conexões escolhidas, não restringe nada", async () => {
    await listar({ whatsapps: [] });

    expect(condicaoDeConexao()).toBeUndefined();
    expect(where().whatsappId).toBeUndefined();
  });

  it("uma conexão vira `whatsappId IN (...)`", async () => {
    await listar({ whatsapps: [VAREJO] });

    expect(condicaoDeConexao()).toEqual({
      whatsappId: { [Op.in]: [VAREJO] }
    });
  });

  /*
   * O erro que o filtro de atendente já cometeu: montar a condição como
   * INTERSEÇÃO. Um ticket pertence a UMA conexão, então escolher as duas tem
   * de devolver a união — com interseção, a Ritech marcaria Varejo e Atacado
   * e veria lista vazia, que é o oposto do que ela pediu.
   */
  it("duas conexões devolvem a UNIÃO, não a interseção", async () => {
    await listar({ whatsapps: [VAREJO, ATACADO] });

    expect(condicaoDeConexao()).toEqual({
      whatsappId: { [Op.in]: [VAREJO, ATACADO] }
    });
  });

  /*
   * O where base é `meus OU pendentes`. Escrevendo `whatsappId` na raiz em vez
   * de empilhar em `Op.and`, o filtro conviveria — mas a exclusão por etiqueta
   * e o filtro de atendente também escrevem em `Op.and`, e quem chegasse por
   * último apagaria o anterior. Foi assim que etiqueta + atendente ficaram
   * quebrados até 2026-08-19.
   */
  it("convive com o filtro de atendente sem apagá-lo", async () => {
    await listar({ whatsapps: [ATACADO], users: [7] });

    expect(condicaoDeConexao()).toEqual({
      whatsappId: { [Op.in]: [ATACADO] }
    });
    expect(condicoesE().find(c => c && c.userId !== undefined)).toEqual({
      userId: { [Op.in]: [7] }
    });
  });

  it("não substitui o recorte base de `meus OU pendentes`", async () => {
    await listar({ whatsapps: [VAREJO] });

    expect(where()[Op.or]).toBeDefined();
    expect(where().companyId).toBe(EMPRESA);
  });

  /*
   * Filtrar por conexão não pode custar uma consulta a mais por clique — foi
   * o que o filtro de atendente fazia (um findAll por pessoa, sem companyId e
   * sem attributes, trazendo dezenas de milhares de linhas para o Node).
   */
  it("não faz consulta extra para montar o filtro", async () => {
    await listar({ whatsapps: [VAREJO, ATACADO] });

    expect(mock(Ticket.findAll)).not.toHaveBeenCalled();
  });
});

/*
 * A visita do super (2026-11-30): ele mora na empresa 1 e tem conexão padrão
 * lá. Aplicada à empresa visitada, essa conexão esvaziava a FixIA do cliente
 * (Lidia - CB iPhones, empresa 42). A conexão padrão só vale para usuário DA
 * empresa que está sendo listada.
 */
describe("conexão padrão do atendente", () => {
  const condicaoDoAtendente = () =>
    condicoesE().find(c => c && c.whatsappId !== undefined);

  it("usuário da empresa com conexão padrão vê só aquela conexão", async () => {
    mock(User.findByPk).mockResolvedValueOnce({
      whatsappId: VAREJO,
      companyId: EMPRESA
    });

    await listar();

    expect(JSON.stringify(condicoesE())).toContain(String(VAREJO));
  });

  it("na visita, a conexão padrão de OUTRA empresa não recorta nada", async () => {
    mock(User.findByPk).mockResolvedValueOnce({ whatsappId: 36, companyId: 1 });

    await listar();

    expect(condicaoDoAtendente()).toBeUndefined();
    expect(JSON.stringify(condicoesE())).not.toContain("36");
  });
});
