jest.mock("../../../database", () => ({}));
jest.mock("../../../models/User", () => ({}));

import { eventosSql, vendasSql, atendimentosSql } from "../RelatorioDeVendedoresService";

const nomes = (sql: string) => [...new Set(sql.match(/:(\w+)/g))].sort();

describe("relatório de vendedores — SQL", () => {
  it("todo :nome tem valor nos replacements (sem ::cast escondido)", () => {
    for (const sql of [eventosSql, vendasSql, atendimentosSql]) {
      expect(nomes(sql).every(n => [":companyId", ":fim", ":inicio"].includes(n))).toBe(true);
    }
  });

  it("o dia é o civil do Brasil", () => {
    expect(eventosSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
    expect(vendasSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
  });

  it("venda de ligação exige o clique do MESMO vendedor antes do fechamento", () => {
    expect(vendasSql).toContain(`ev."type" = 'call_requested'`);
    expect(vendasSql).toContain(`ev."userId" = f."vendedor"`);
    expect(vendasSql).toContain(`ev."createdAt" <= f."fechouEm"`);
  });

  it("vendas usam a régua compartilhada com as Metas", () => {
    expect(vendasSql).toContain(`tt."tagId" = p."closedTagId"`);
    expect(vendasSql).toContain(`coalesce(t."commissionUserId", t."userId")`);
  });
});
