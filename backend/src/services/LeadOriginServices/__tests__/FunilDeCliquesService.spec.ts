// O funil da landing (14/10/2026). Olha o SQL que chega ao driver: as quebras
// de SQL cru deste projeto não aparecem no tsc nem em teste com model mockado.
jest.mock("../../../database", () => ({ __esModule: true, default: { query: jest.fn() } }));

import FunilDeCliquesService from "../FunilDeCliquesService";
import sequelize from "../../../database";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  mock(sequelize.query)
    .mockResolvedValueOnce([{ total: "100", conversas: "40", com_gclid: "90" }])
    .mockResolvedValueOnce([
      { campanha: "Notebook", cliques: "60", conversas: "30", com_gclid: "58" },
      { campanha: "(sem campanha)", cliques: "40", conversas: "10", com_gclid: "32" }
    ])
    .mockResolvedValueOnce([
      { total: "200", via_clique: "40", meta_anuncio: "30", google_pela_frase: "20", outra_origem: "10", sem_origem: "100" }
    ]);
});

describe("FunilDeCliquesService", () => {
  it("separa cliques que viraram conversa dos que sumiram, e calcula a taxa", async () => {
    const r = await FunilDeCliquesService({ companyId: 9, dateFrom: "2026-09-14", dateTo: "2026-10-13" });
    expect(r.cliques).toEqual({ total: 100, comConversa: 40, semConversa: 60, comGclid: 90, taxaDeConversa: 40 });
    expect(r.porCampanha[0]).toMatchObject({ campanha: "Notebook", taxaDeConversa: 50 });
  });

  it("as categorias de atendimento somam o total (não se sobrepõem)", async () => {
    const r = await FunilDeCliquesService({ companyId: 9 });
    const a = r.atendimentos;
    expect(a.viaClique + a.metaAnuncio + a.googlePelaFrase + a.outraOrigem + a.semOrigem).toBe(a.total);
  });

  it("sem clique nenhum a taxa é NULA, nunca 0%", async () => {
    mock(sequelize.query).mockReset();
    mock(sequelize.query)
      .mockResolvedValueOnce([{ total: "0", conversas: "0", com_gclid: "0" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: "0" }]);
    const r = await FunilDeCliquesService({ companyId: 9 });
    expect(r.cliques.taxaDeConversa).toBeNull();
  });

  it("o companyId entra em TODAS as consultas e as datas vão por replacement", async () => {
    await FunilDeCliquesService({ companyId: 9, dateFrom: "2026-09-14", dateTo: "2026-10-13" });
    for (const [sql, opcoes] of mock(sequelize.query).mock.calls) {
      expect(sql).toContain(":companyId");
      expect(opcoes.replacements.companyId).toBe(9);
      expect(sql).not.toContain("2026-09-14");
    }
  });

  it("não usa dois-pontos duplos (colidem com os replacements do Sequelize)", async () => {
    await FunilDeCliquesService({ companyId: 9 });
    for (const [sql] of mock(sequelize.query).mock.calls) {
      expect(sql).not.toMatch(/::/);
    }
  });

  it("sem período, não filtra data", async () => {
    await FunilDeCliquesService({ companyId: 9 });
    expect(mock(sequelize.query).mock.calls[0][0]).not.toContain(":de");
  });
});

describe("visita de preview (2026-10-20)", () => {
  it("as duas consultas de cliques descartam o preview do WordPress", async () => {
    await FunilDeCliquesService({ companyId: 9 });
    const [c1, c2] = mock(sequelize.query).mock.calls.map(([sql]: any) => sql);
    for (const sql of [c1, c2]) {
      expect(sql).toContain(`coalesce(page, '') !~ '[?&]preview(_id|_nonce)?='`);
    }
  });
});
