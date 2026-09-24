jest.mock("../../../database", () => ({}));
jest.mock("../../../models/User", () => ({}));
jest.mock("../../../models/SalesGoal", () => ({}));

import { vendasDoMesSql } from "../PainelDeMetasService";

describe("vendasDoMesSql", () => {
  it("usa a régua de venda dos Relatórios e corta pela entrada na coluna de fechamento", () => {
    expect(vendasDoMesSql).toContain(`coalesce(t."value", 0) > 0`);
    expect(vendasDoMesSql).toContain(`tt."tagId" = p."closedTagId"`);
    expect(vendasDoMesSql).toContain(`"fechouEm" >= :inicio AND "fechouEm" < :fim`);
    expect(vendasDoMesSql).toContain(`coalesce(t."commissionUserId", t."userId")`);
  });

  it("todo :nome tem valor nos replacements", () => {
    const nomes = new Set(vendasDoMesSql.match(/:(\w+)/g));
    expect([...nomes].sort()).toEqual([":companyId", ":fim", ":inicio"]);
  });
});
