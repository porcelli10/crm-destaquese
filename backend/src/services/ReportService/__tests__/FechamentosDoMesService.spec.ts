jest.mock("../../../database", () => ({}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({}));

import {
  agruparFechamentos,
  fechamentosSql,
  vendasNovasDoMesSql,
  linhaParaFechamento,
  mesSeguinte,
  MES_VALIDO,
  FechamentoDoMes
} from "../FechamentosDoMesService";

/*
 * Fechamentos do mês (2026-10-26): a PRIMEIRA entrada do card numa coluna de
 * fechamento de cada funil, lida da linha do tempo — a data que sobrevive ao
 * card ser levado para outro funil. A consulta é conferida pela forma; as
 * contas, aqui.
 */

const nomes = (sql: string) => [...new Set(sql.match(/:(\w+)/g))].sort();

describe("fechamentos do mês — SQL", () => {
  it("todo :nome tem valor nos replacements (sem ::cast escondido)", () => {
    expect(nomes(fechamentosSql)).toEqual([":companyId", ":fim", ":inicio"]);
    expect(fechamentosSql).not.toContain("::");
  });

  it("lê a entrada na coluna de fechamento da LINHA DO TEMPO, não só do vínculo atual", () => {
    expect(fechamentosSql).toContain(`e."type" = 'column_changed'`);
    expect(fechamentosSql).toContain(`e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)`);
    // o vínculo atual entra como segunda fonte, para o card anterior a 2026-08-21
    expect(fechamentosSql).toContain(`FROM "TicketTags" tt`);
    expect(fechamentosSql).toContain("UNION ALL");
  });

  it("um fechamento é a PRIMEIRA entrada, por card e por funil", () => {
    expect(fechamentosSql).toContain(`min(en."createdAt") AS "fechouEm"`);
    expect(fechamentosSql).toContain(`GROUP BY en."ticketId", tg."pipelineId"`);
  });

  it("usa a régua compartilhada de coluna de fechamento", () => {
    expect(fechamentosSql).toMatch(/WITH\s+fechamento AS \(/);
    expect(fechamentosSql).toContain(`tg."kanban" = 1`);
  });

  it("o dia é o civil do Brasil e o recorte é pelo instante do fechamento", () => {
    expect(fechamentosSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
    expect(fechamentosSql).toContain(`p."fechouEm" >= :inicio AND p."fechouEm" < :fim`);
  });

  it("valor fixado no evento vence o do card; sem ele, o card menos as vendas novas", () => {
    expect(fechamentosSql).toContain(`coalesce(d."valorFixado",`);
    expect(fechamentosSql).toContain(`GREATEST(coalesce(t."value", 0) - coalesce(`);
    expect(fechamentosSql).toContain(`h."isAdditionalSale"`);
    expect(fechamentosSql).toContain(`CAST(e."payload"->>'value' AS numeric)`);
  });

  it("venda nova entra no mês da DATA dela, com o valor só dela", () => {
    expect(vendasNovasDoMesSql).toContain(`h."valueDate" >= :inicio AND h."valueDate" < :fim`);
    expect(vendasNovasDoMesSql).toContain(`GREATEST(h."value" - coalesce(h."previousValue", 0), 0) AS "value"`);
    expect(vendasNovasDoMesSql).toContain(`true AS "novaVenda"`);
    // o card tem de ter fechado alguma vez
    expect(vendasNovasDoMesSql).toContain(`JOIN primeira pr ON pr."ticketId" = h."ticketId"`);
    expect(vendasNovasDoMesSql).toContain(`h."companyId" = :companyId`);
  });

  it("`at` não é alias: é palavra reservada do Postgres", () => {
    expect(fechamentosSql).not.toMatch(/\bLEFT JOIN atual at\b/);
  });
});

describe("mês", () => {
  it("valida AAAA-MM", () => {
    expect(MES_VALIDO.test("2026-10")).toBe(true);
    expect(MES_VALIDO.test("2026-13")).toBe(false);
    expect(MES_VALIDO.test("26-10")).toBe(false);
  });

  it("mês seguinte vira o ano", () => {
    expect(mesSeguinte("2026-10")).toBe("2026-11");
    expect(mesSeguinte("2026-12")).toBe("2027-01");
  });
});

const fechamento = (extra: Partial<FechamentoDoMes>): FechamentoDoMes => ({
  ticketId: 1,
  uuid: null,
  contactId: 1,
  nome: "Cliente",
  numero: "5511999999999",
  pipeline: { id: 6, name: "Aquisição" },
  coluna: { id: 227, name: "Fechado" },
  fechouEm: "2026-10-02T14:46:22.000Z",
  dia: "2026-10-02",
  value: 1000,
  valorFixado: false,
  novaVenda: false,
  valueKind: "monthly",
  saleChannel: null,
  vendedor: null,
  colunaAtual: null,
  ...extra
});

describe("agruparFechamentos", () => {
  it("soma por funil e separa mensal, único, sem valor e sem tipo", () => {
    const { total, porFunil } = agruparFechamentos([
      fechamento({ ticketId: 1, value: 1599, valueKind: "monthly" }),
      fechamento({ ticketId: 2, value: 3000, valueKind: "one_time" }),
      fechamento({ ticketId: 3, value: 0, valueKind: null }),
      fechamento({ ticketId: 4, value: 500, valueKind: null }),
      fechamento({
        ticketId: 5,
        value: 800,
        valueKind: "monthly",
        pipeline: { id: 77, name: "Recuperação" },
        coluna: { id: 1160, name: "Recuperado (WIN)" }
      })
    ]);

    expect(total).toEqual({
      fechamentos: 5,
      valor: 5899,
      mensal: 2399,
      unico: 3000,
      semValor: 1,
      semTipo: 1
    });
    expect(porFunil.map(f => f.pipeline.name)).toEqual(["Aquisição", "Recuperação"]);
    expect(porFunil[0]).toMatchObject({ fechamentos: 4, valor: 5099, mensal: 1599, unico: 3000, semValor: 1, semTipo: 1 });
    expect(porFunil[1]).toMatchObject({ fechamentos: 1, valor: 800, mensal: 800 });
  });

  it("valor zero não conta como 'sem tipo' — é 'sem valor'", () => {
    const { total } = agruparFechamentos([fechamento({ value: 0, valueKind: null })]);
    expect(total.semValor).toBe(1);
    expect(total.semTipo).toBe(0);
  });

  it("vazio dá zeros e nenhum funil", () => {
    expect(agruparFechamentos([])).toEqual({
      total: { fechamentos: 0, valor: 0, mensal: 0, unico: 0, semValor: 0, semTipo: 0 },
      porFunil: []
    });
  });

  it("centavos: 1666.67 + 1666.66 não vira dízima", () => {
    const { total } = agruparFechamentos([
      fechamento({ ticketId: 1, value: 1666.67 }),
      fechamento({ ticketId: 2, value: 1666.66 })
    ]);
    expect(total.valor).toBe(3333.33);
  });
});

describe("linhaParaFechamento", () => {
  it("converte a linha do driver (strings numéricas, nulos)", () => {
    const f = linhaParaFechamento({
      ticketId: "162606",
      uuid: "abc",
      contactId: "10",
      nome: "Reinaldo",
      numero: "556799999999",
      pipelineId: "6",
      pipelineName: "Aquisição",
      tagId: "227",
      tagName: "Fechado",
      fechouEm: "2026-10-22T17:46:43.835Z",
      dia: "2026-10-22",
      value: "1997.00",
      valueKind: "monthly",
      saleChannel: null,
      vendedorId: "1",
      vendedorNome: "Fábio",
      atualId: "1152",
      atualNome: "Ativo",
      atualPipelineId: "76",
      valorFixado: true
    });
    expect(f.valorFixado).toBe(true);
    expect(f).toMatchObject({
      ticketId: 162606,
      value: 1997,
      valueKind: "monthly",
      pipeline: { id: 6, name: "Aquisição" },
      coluna: { id: 227, name: "Fechado" },
      vendedor: { id: 1, name: "Fábio" },
      colunaAtual: { id: 1152, name: "Ativo", pipelineId: 76 }
    });
  });

  it("tipo desconhecido vira nulo; sem autor e sem coluna atual viram nulos", () => {
    const f = linhaParaFechamento({
      ticketId: 1,
      tagId: 227,
      fechouEm: "2026-10-01T10:00:00Z",
      dia: "2026-10-01",
      value: "0",
      valueKind: "anual",
      vendedorId: null,
      atualId: null
    });
    expect(f.valueKind).toBeNull();
    expect(f.vendedor).toBeNull();
    expect(f.colunaAtual).toBeNull();
    expect(f.value).toBe(0);
  });
});
