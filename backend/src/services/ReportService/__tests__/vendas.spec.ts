/*
 * Vendas no relatório: a régua é a MESMA que dispara o Purchase para a Meta —
 * valor > 0 e o card na coluna de fechamento do funil. Estes testes travam as
 * contas puras e a forma do SQL; a consulta inteira é conferida em
 * `TicketsReportService.sql.spec.ts`.
 *
 * Desde 2026-11-20 são duas perguntas: o DINHEIRO (quantidade, valor, ticket
 * médio, comissão) corta pela data da venda; a TAXA continua sendo da coorte
 * (dos atendimentos abertos no período, quantos viraram venda).
 */
import {
  resumirVendas,
  taxaDeConversao,
  ticketMedio,
  vendasCte,
  vendasNoPeriodoCte,
  vendasSelect
} from "../vendas";

describe("taxaDeConversao", () => {
  it("é vendas sobre atendimentos, em %, com uma casa", () => {
    expect(taxaDeConversao(1, 42)).toBe(2.4);
    expect(taxaDeConversao(3, 8)).toBe(37.5);
  });

  it("é null sem atendimento — 0% afirmaria um fracasso que não houve", () => {
    expect(taxaDeConversao(0, 0)).toBeNull();
  });

  it("é 0 quando houve atendimento e nenhuma venda", () => {
    expect(taxaDeConversao(0, 10)).toBe(0);
  });
});

describe("ticketMedio", () => {
  it("é valor sobre vendas, com duas casas", () => {
    expect(ticketMedio(10000, 3)).toBe(3333.33);
  });

  it("é null sem venda", () => {
    expect(ticketMedio(0, 0)).toBeNull();
  });
});

describe("resumirVendas", () => {
  it("monta o resumo a partir da linha do driver, com strings numéricas", () => {
    const r = resumirVendas(
      { salesCount: "2", salesValue: "7000.00", cohortSalesCount: "2", valueOutsideClosing: "1" },
      50
    );
    expect(r).toEqual({
      count: 2,
      value: 7000,
      averageTicket: 3500,
      cohortCount: 2,
      conversionRate: 4,
      valueOutsideClosing: 1,
      commission: 0,
      salesWithoutCommission: 0,
      commissionByUser: []
    });
  });

  it("o caso do print: 1 venda de 3.500 vira ticket médio 3.500", () => {
    const r = resumirVendas({ salesCount: 1, salesValue: 3500, cohortSalesCount: 1 }, 1);
    expect(r.count).toBe(1);
    expect(r.value).toBe(3500);
    expect(r.averageTicket).toBe(3500);
    expect(r.conversionRate).toBe(100);
  });

  it("a taxa é da COORTE, o dinheiro é do PERÍODO — a Empresa 1 em novembro/2026", () => {
    // 7 vendas fechadas no mês (R$ 19.832), mas só 1 de atendimento aberto no
    // mês, em 216 atendimentos. O cartão mostrava "1 venda · R$ 3.000".
    const r = resumirVendas(
      { salesCount: "7", salesValue: "19832.00", cohortSalesCount: "1" },
      216
    );
    expect(r.count).toBe(7);
    expect(r.value).toBe(19832);
    expect(r.averageTicket).toBe(2833.14);
    expect(r.cohortCount).toBe(1);
    // 1 ÷ 216, e não 7 ÷ 216: a taxa continua sendo uma fração de verdade.
    expect(r.conversionRate).toBe(0.5);
  });

  it("linha vazia vira zeros e nulos, nunca NaN", () => {
    const r = resumirVendas(undefined, 0);
    expect(r).toEqual({
      count: 0,
      value: 0,
      averageTicket: null,
      cohortCount: 0,
      conversionRate: null,
      valueOutsideClosing: 0,
      commission: 0,
      salesWithoutCommission: 0,
      commissionByUser: []
    });
  });
});

describe("o SQL", () => {
  it("resolve o funil do card, ou o padrão da empresa por position", () => {
    const sql = vendasCte("filtered", 18);
    expect(sql).toContain(`coalesce(
               f."pipelineId"`);
    expect(sql).toContain(`WHERE pp."companyId" = 18`);
    expect(sql).toContain(`ORDER BY pp."position" ASC, pp."id" ASC`);
    // régua única de fechamento (09/10/2026): closedTagId OU papel 'closed' OU nome
    expect(sql).toContain(`tg."id" = p."closedTagId"`);
    expect(sql).toContain(`tg."papel" = 'closed'`);
  });

  it("não duplica o card com 2 colunas de fechamento — LATERAL com LIMIT 1 (a tabela não tem índice único)", () => {
    const sql = vendasCte("filtered", 18);
    expect(sql).toMatch(/LEFT JOIN LATERAL \([\s\S]*LIMIT 1\s*\) fc ON TRUE/);
  });

  it("recusa companyId que não é inteiro positivo — o valor entra em SQL cru", () => {
    expect(() => vendasCte("filtered", NaN)).toThrow();
    expect(() => vendasCte("filtered", 0)).toThrow();
    expect(() => vendasCte("filtered", 1.5)).toThrow();
  });

  it("quantidade e valor saem das vendas do PERÍODO; a coorte fica com a taxa e o que ficou fora", () => {
    const sql = vendasSelect();
    expect(sql).toContain(`(SELECT count(*) FROM vendas_periodo) AS "salesCount"`);
    expect(sql).toContain(`(SELECT coalesce(sum("value"), 0) FROM vendas_periodo) AS "salesValue"`);
    expect(sql).toContain(`WHERE "naColunaDeFechamento" AND "value" > 0) AS "cohortSalesCount"`);
    expect(sql).toContain(`WHERE NOT "naColunaDeFechamento" AND "value" > 0) AS "valueOutsideClosing"`);
  });
});

describe("o card que fechou e foi para outro funil continua sendo venda (2026-11-20)", () => {
  const sql = vendasNoPeriodoCte("filaAgora", 1, "2026-11-01", "2026-11-20");

  it("é venda quem ESTÁ na coluna de fechamento OU já fechou e passou de funil", () => {
    expect(sql).toMatch(
      /AND \(EXISTS \(SELECT 1 FROM "TicketTags" tt[\s\S]*?FROM fechamento fc\)\)\s*OR EXISTS \(\s*SELECT 1\s*FROM "TicketEvents" ev/
    );
  });

  it("'já fechou' vem da linha do tempo: uma entrada numa coluna de fechamento", () => {
    expect(sql).toContain(`JOIN fechamento fcx ON CAST(fcx."id" AS text) = ev."payload"->>'toTagId'`);
    expect(sql).toContain(`AND ev."type" = 'column_changed'`);
    // o CAST é do id para texto: um toTagId que não é número não derruba a consulta
    expect(sql).not.toContain(`CAST(ev."payload"->>'toTagId' AS integer)`);
  });

  it("só conta em OUTRO funil: voltar para uma coluna do mesmo funil é venda desfeita", () => {
    expect(sql).toContain(`AND ta."pipelineId" IS NOT DISTINCT FROM tf."pipelineId"))`);
    expect(sql).toMatch(/AND NOT EXISTS \(SELECT 1 FROM "TicketTags" tta[\s\S]*?IS NOT DISTINCT FROM tf\."pipelineId"/);
  });

  it("card que saiu do quadro (sem coluna nenhuma) não conta", () => {
    expect(sql).toMatch(
      /AND EXISTS \(SELECT 1 FROM "TicketTags" tta\s*JOIN "Tags" ta ON ta\."id" = tta\."tagId" AND ta\."kanban" = 1\s*WHERE tta\."ticketId" = t\."id"\)/
    );
  });

  it("a taxa de conversão usa a mesma régua: o lead que fechou e mudou de funil converteu", () => {
    expect(vendasCte("filtered", 1)).toContain(
      `OR EXISTS (SELECT 1 FROM fechadas_base fb WHERE fb."id" = f."id")) AS "naColunaDeFechamento"`
    );
  });
});

describe("as vendas pela data da venda", () => {
  it("corta pela data da VENDA (vendeuEm), com as mesmas pontas -03:00 da tela", () => {
    const sql = vendasNoPeriodoCte("filaAgora", 1, "2026-11-01", "2026-11-20");
    expect(sql).toContain(`v."vendeuEm" >= '2026-11-01 00:00:00-03:00'`);
    expect(sql).toContain(`v."vendeuEm" <= '2026-11-20 23:59:59.999-03:00'`);
    // a comissão é gravada no card: sai da linha do CARD, na mesma data
    expect(sql).toContain(`b."vendeuEm" >= '2026-11-01 00:00:00-03:00'`);
  });

  it("não corta pela entrada na coluna: card que sai e volta mudaria a venda de mês", () => {
    const sql = vendasNoPeriodoCte("filaAgora", 60, "2026-11-01", "2026-11-20");
    expect(sql).not.toMatch(/"fechouEm" [<>]=/);
    // a data lançada vence; a entrada na coluna só vale para o card sem ela
    expect(sql).toContain(`CASE WHEN t."valueAt" IS NOT NULL THEN t."valueAt"`);
  });

  it("os outros filtros da tela continuam valendo: só entra venda de atendimento do recorte", () => {
    const sql = vendasNoPeriodoCte("filaAgora", 1, "2026-11-01", "2026-11-20");
    expect(sql).toContain(`WHERE v."id" IN (SELECT tk."id" FROM filaAgora tk)`);
    expect(sql).toContain(`WHERE b."id" IN (SELECT tk."id" FROM filaAgora tk)`);
  });

  it("sem período não há corte de data — e data fora do formato não chega ao SQL", () => {
    expect(vendasNoPeriodoCte("filaAgora", 1)).not.toMatch(/"vendeuEm" [<>]=/);
    const sql = vendasNoPeriodoCte("filaAgora", 1, "2026-11-01'; DROP", undefined);
    expect(sql).not.toContain("DROP");
    expect(sql).not.toMatch(/"vendeuEm" [<>]=/);
  });

  it("a empresa entra escrita no SQL, sem dois-pontos para o Sequelize ler como replacement", () => {
    const sql = vendasNoPeriodoCte("filaAgora", 18, "2026-11-01", "2026-11-20");
    expect(sql).not.toContain(":companyId");
    expect(sql).toContain(`tg."companyId" = 18`);
    expect(() => vendasNoPeriodoCte("filaAgora", 0)).toThrow();
    expect(() => vendasNoPeriodoCte("filaAgora", NaN)).toThrow();
  });

  it("a venda nova no mesmo card conta na data DELA", () => {
    const sql = vendasNoPeriodoCte("filaAgora", 1, "2026-11-01", "2026-11-20");
    expect(sql).toContain(`coalesce(a."userId", b."vendedor"), a."valueDate"
      FROM adicionais a`);
  });
});

describe("a comissão no resumo", () => {
  it("soma a fotografia gravada e conta as vendas sem % configurado", () => {
    const sql = vendasSelect();
    expect(sql).toContain(`coalesce(sum("commissionAmount"), 0) FROM vendas_periodo_base`);
    expect(sql).toContain(`WHERE "commissionAmount" IS NULL) AS "salesWithoutCommission"`);
    expect(sql).toContain(`LEFT JOIN "Users" u ON u."id" = v."commissionUserId"`);
  });

  it("resumirVendas devolve comissão, cobertura e a repartição por pessoa", () => {
    const r = resumirVendas(
      {
        salesCount: "2",
        salesValue: "13500",
        commissionValue: "1350.00",
        salesWithoutCommission: "0",
        commissionByUser: [
          { id: 7, name: "Ana", vendas: "1", valor: "10000", comissao: "1000" },
          { id: null, name: null, vendas: "1", valor: "3500", comissao: null }
        ]
      },
      10
    );
    expect(r.commission).toBe(1350);
    expect(r.salesWithoutCommission).toBe(0);
    expect(r.commissionByUser).toEqual([
      { id: 7, name: "Ana", sales: 1, value: 10000, commission: 1000 },
      { id: null, name: null, sales: 1, value: 3500, commission: null }
    ]);
  });
});
