// O clique da landing também vai para a TABELA (14/10/2026): é ela que mede o funil.
jest.mock("../../../libs/cache", () => ({ __esModule: true, get: jest.fn(), set: jest.fn() }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn(), findOrCreate: jest.fn() } }));
jest.mock("../../../models/LeadClick", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findOrCreate: jest.fn(), update: jest.fn(), destroy: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { registrarClique, lerClique, marcarCliqueComoConversa } from "../cliquesDeOrigem";
import { get, set } from "../../../libs/cache";
import LeadClick from "../../../models/LeadClick";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  mock(LeadClick.findOrCreate).mockResolvedValue([{}, true]);
  mock(LeadClick.destroy).mockResolvedValue(0);
});

describe("registrarClique", () => {
  it("grava no Redis E na tabela, com os campos da landing", async () => {
    await registrarClique(9, "7f3a2b", {
      gclid: "G1",
      utm_campaign: "Celular geral",
      utm_term: "conserto jbl",
      pagina: "/jbl"
    });

    expect(set).toHaveBeenCalledTimes(1);
    const arg = mock(LeadClick.findOrCreate).mock.calls[0][0];
    expect(arg.where).toEqual({ companyId: 9, code: "7f3a2b" });
    expect(arg.defaults).toMatchObject({
      companyId: 9,
      code: "7f3a2b",
      gclid: "G1",
      utmCampaign: "Celular geral",
      utmTerm: "conserto jbl",
      page: "/jbl",
      wbraid: null
    });
  });

  it("o mesmo código de novo NÃO cria outra linha (findOrCreate pelo par empresa+código)", async () => {
    await registrarClique(9, "aaaaaa", { gclid: "A" });
    await registrarClique(9, "aaaaaa", { gclid: "B" });
    for (const c of mock(LeadClick.findOrCreate).mock.calls) {
      expect(c[0].where).toEqual({ companyId: 9, code: "aaaaaa" });
    }
  });

  it("Redis fora não impede a tabela", async () => {
    mock(set).mockRejectedValue(new Error("redis fora"));
    await expect(registrarClique(9, "bbbbbb", { gclid: "X" })).resolves.toBeUndefined();
    expect(LeadClick.findOrCreate).toHaveBeenCalled();
  });

  it("tabela fora não derruba a página do cliente", async () => {
    mock(LeadClick.findOrCreate).mockRejectedValue(new Error("banco fora"));
    await expect(registrarClique(9, "cccccc", { gclid: "X" })).resolves.toBeUndefined();
    expect(set).toHaveBeenCalled();
  });
});

describe("lerClique", () => {
  it("Redis tem o clique: devolve sem ir à tabela", async () => {
    mock(get).mockResolvedValue(JSON.stringify({ gclid: "R" }));
    expect(await lerClique(9, "dddddd")).toEqual({ gclid: "R" });
    expect(LeadClick.findOne).not.toHaveBeenCalled();
  });

  it("Redis expirou: a tabela devolve o clique, inclusive o gclid", async () => {
    mock(get).mockResolvedValue(null);
    mock(LeadClick.findOne).mockResolvedValue({
      gclid: "T",
      utmCampaign: "Notebook",
      utmContent: "grupo-a",
      createdAt: new Date("2026-08-01T12:00:00Z")
    });
    const c: any = await lerClique(9, "eeeeee");
    expect(c).toMatchObject({ gclid: "T", utm_campaign: "Notebook", utm_content: "grupo-a" });
    expect(mock(LeadClick.findOne).mock.calls[0][0].where).toEqual({ companyId: 9, code: "eeeeee" });
  });

  it("Redis fora E sem linha: null, sem lançar", async () => {
    mock(get).mockRejectedValue(new Error("redis fora"));
    mock(LeadClick.findOne).mockResolvedValue(null);
    expect(await lerClique(9, "ffffff")).toBeNull();
  });
});

describe("marcarCliqueComoConversa", () => {
  it("só preenche quando o clique ainda não tem atendimento", async () => {
    await marcarCliqueComoConversa(9, "gggggg", 42);
    const [valores, opcoes] = mock(LeadClick.update).mock.calls[0];
    expect(valores.ticketId).toBe(42);
    expect(opcoes.where).toEqual({ companyId: 9, code: "gggggg", ticketId: null });
  });

  it("nunca lança", async () => {
    mock(LeadClick.update).mockRejectedValue(new Error("banco fora"));
    await expect(marcarCliqueComoConversa(9, "hhhhhh", 1)).resolves.toBeUndefined();
  });
});
