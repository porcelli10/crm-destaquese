jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn().mockResolvedValue([]) }
}));

import sequelize from "../../../database";
import ColunasParadasDoKanbanService, {
  CardsParadosDoKanbanService
} from "../ColunasParadasDoKanbanService";

const query = sequelize.query as unknown as jest.Mock;

describe("ColunasParadasDoKanbanService (a string que chega ao driver)", () => {
  beforeEach(() => query.mockClear());

  it("escopa pela empresa, tira fechamento/perda e não usa `::`", async () => {
    await ColunasParadasDoKanbanService(9, 7, null, Date.parse("2026-11-10T20:00:00Z"));
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toContain(`tg."companyId" = :companyId`);
    expect(sql).toContain(`t."companyId" = :companyId`);
    expect(sql).toContain(`'lost'`);
    expect(sql).toContain(`closedTagId`);
    expect(sql).not.toMatch(/::/);
    expect(sql).not.toContain(":ignoradas");
    expect(opts.replacements.limite.toISOString()).toBe("2026-11-03T20:00:00.000Z");
    expect(opts.replacements.limiteAnterior.getTime()).toBe(0);
  });

  it("o aviso anterior recua pelo limiar, e as colunas ignoradas entram no NOT IN", async () => {
    await ColunasParadasDoKanbanService(
      9,
      7,
      new Date("2026-11-09T20:00:00Z"),
      Date.parse("2026-11-10T20:00:00Z"),
      [12, 40]
    );
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toContain(`tg."id" NOT IN (:ignoradas)`);
    expect(opts.replacements.ignoradas).toEqual([12, 40]);
    expect(opts.replacements.limiteAnterior.toISOString()).toBe("2026-11-02T20:00:00.000Z");
  });

  it("a lista de destaque usa o MESMO recorte do resumo", async () => {
    const agora = Date.parse("2026-11-10T20:00:00Z");
    await ColunasParadasDoKanbanService(9, 7, null, agora, [12]);
    await CardsParadosDoKanbanService(9, 7, agora, [12]);
    const recorte = (sql: string) =>
      sql.slice(sql.indexOf(`WHERE tg."companyId"`), sql.indexOf(`NOT IN (:ignoradas)`));
    const [resumo, lista] = query.mock.calls.map(c => c[0]);
    expect(recorte(lista)).toBe(recorte(resumo));
    expect(lista).toContain("LIMIT 5000");
    expect(lista).not.toMatch(/::/);
  });
});
