/*
 * Vendas no relatório: a régua é a MESMA que dispara o Purchase para a Meta —
 * valor > 0 e o card na coluna de fechamento do funil. Estes testes travam as
 * contas puras e a forma do SQL; a consulta inteira é conferida em
 * `TicketsReportService.sql.spec.ts`.
 */
import {
  resumirVendas,
  taxaDeConversao,
  ticketMedio,
  vendasCte,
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
      { salesCount: "2", salesValue: "7000.00", valueOutsideClosing: "1" },
      50
    );
    expect(r).toEqual({
      count: 2,
      value: 7000,
      averageTicket: 3500,
      conversionRate: 4,
      valueOutsideClosing: 1
    });
  });

  it("o caso do print: 1 venda de 3.500 vira ticket médio 3.500", () => {
    const r = resumirVendas({ salesCount: 1, salesValue: 3500 }, 1);
    expect(r.count).toBe(1);
    expect(r.value).toBe(3500);
    expect(r.averageTicket).toBe(3500);
    expect(r.conversionRate).toBe(100);
  });

  it("linha vazia vira zeros e nulos, nunca NaN", () => {
    const r = resumirVendas(undefined, 0);
    expect(r).toEqual({
      count: 0,
      value: 0,
      averageTicket: null,
      conversionRate: null,
      valueOutsideClosing: 0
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
    expect(sql).toContain(`fc."tagId" = p."closedTagId"`);
  });

  it("deduplica TicketTags antes do JOIN — a tabela não tem índice único", () => {
    expect(vendasCte("filtered", 18)).toContain(
      `SELECT DISTINCT tt."ticketId", tt."tagId" FROM "TicketTags" tt`
    );
  });

  it("recusa companyId que não é inteiro positivo — o valor entra em SQL cru", () => {
    expect(() => vendasCte("filtered", NaN)).toThrow();
    expect(() => vendasCte("filtered", 0)).toThrow();
    expect(() => vendasCte("filtered", 1.5)).toThrow();
  });

  it("só conta venda com valor E coluna de fechamento, e separa o que ficou fora", () => {
    const sql = vendasSelect();
    expect(sql).toContain(`WHERE "naColunaDeFechamento" AND "value" > 0) AS "salesCount"`);
    expect(sql).toContain(`WHERE "naColunaDeFechamento" AND "value" > 0) AS "salesValue"`);
    expect(sql).toContain(`WHERE NOT "naColunaDeFechamento" AND "value" > 0) AS "valueOutsideClosing"`);
  });
});
