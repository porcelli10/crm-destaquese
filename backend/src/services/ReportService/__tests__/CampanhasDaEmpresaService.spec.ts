jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn() }
}));

import CampanhasDaEmpresaService, {
  MAX_CAMPANHAS,
  campanhasDaEmpresaSql
} from "../CampanhasDaEmpresaService";
import { PLATAFORMA_SQL, ROTULO_SQL } from "../fechamentoPorOrigem";
import sequelize from "../../../database";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(sequelize.query).mockResolvedValue([]);
});

describe("a lista de campanhas da empresa", () => {
  it("rotula pela MESMA expressão do filtro e da tabela de campanhas", () => {
    const sql = campanhasDaEmpresaSql(9);
    expect(sql).toContain(ROTULO_SQL("t", "r", "o"));
    expect(sql).toContain(PLATAFORMA_SQL("t", "r", "o"));
  });

  it("é da base inteira da empresa, sem data, e com a guarda do histórico", () => {
    const sql = campanhasDaEmpresaSql(9);
    expect(sql).toContain(`t."companyId" = 9`);
    expect(sql).toContain(`t."importedHistory" = false`);
    expect(sql).not.toContain("createdAt >=");
    expect(sql).toContain(`LIMIT ${MAX_CAMPANHAS}`);
  });

  it("escapa o id da empresa", () => {
    expect(campanhasDaEmpresaSql("9; DROP" as any)).toContain(
      `t."companyId" = NaN`
    );
  });

  it("devolve as linhas prontas para o seletor", async () => {
    mock(sequelize.query).mockResolvedValue([
      { plataforma: "meta", campanha: "Anúncio A", leads: "12", ultimo: "2026-09-01T10:00:00Z" },
      { plataforma: "google", campanha: "google", leads: "3", ultimo: null }
    ]);
    const r = await CampanhasDaEmpresaService(9);
    expect(r).toEqual([
      { platform: "meta", title: "Anúncio A", leads: 12, lastAt: new Date("2026-09-01T10:00:00Z") },
      { platform: "google", title: "google", leads: 3, lastAt: null }
    ]);
  });
});
