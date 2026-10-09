/*
 * Régua por EVENTO da taxa de agendamento (07/10/2026) e fechamento geral. O que se protege: o SQL olha o campo CRIADO
 * no período e a ENTRADA na coluna no período (não o cohort), sobre o recorte sem datas; sem período vira NULL; o
 * resumo separa FixIA (campo) de equipe (só coluna) e a taxa divide por "com conversa"; fechamento classifica por
 * resultado e a taxa é ganho ÷ (ganho + perda).
 */
import {
  agendamentoNoPeriodoSelect,
  fechamentoNoPeriodoSelect,
  resumirAgendamentoNoPeriodo,
  resumirFechamentoNoPeriodo,
  taxaPorAtividade
} from "../agendamentoNoPeriodo";

const WHERE = `"Ticket"."companyId" = 18 AND "Ticket"."importedHistory" = false`;

describe("SQL", () => {
  it("agendamento: campo criado no período OU entrou na coluna no período, com o recorte do relatório", () => {
    const sql = agendamentoNoPeriodoSelect(18, WHERE, "2026-09-01", "2026-09-30");
    expect(sql).toContain(`AS "scheduledInPeriod"`);
    expect(sql).toContain(`FROM "TicketCustomFields" cf`);
    expect(sql).toContain(`lower(btrim(cf."name")) = 'data de agendamento'`);
    expect(sql).toContain(`cf."createdAt" >= '2026-09-01 00:00:00-03:00'`);
    expect(sql).toContain(`cf."createdAt" <= '2026-09-30 23:59:59.999-03:00'`);
    expect(sql).toContain(`te."type" = 'column_changed'`);
    expect(sql).toContain(`lower(btrim(te."payload"->>'toTagName')) = 'agendado'`);
    expect(sql).toContain(`te."createdAt" >= '2026-09-01 00:00:00-03:00'`);
    expect((sql.match(/WHERE "Ticket"\."companyId" = 18/g) || []).length).toBe(2);
    expect(sql).not.toMatch(/(?<!:):[a-zA-Z_]/); // sem :param solto
  });

  it("sem período: NULL (não existe 'no período')", () => {
    expect(agendamentoNoPeriodoSelect(18, WHERE)).toBe(`NULL::json AS "scheduledInPeriod"`);
    expect(fechamentoNoPeriodoSelect(18, WHERE)).toBe(`NULL::json AS "closeOutcome"`);
  });

  it("fechamento: evento closed no período, resultado do motivo com neutro como padrão", () => {
    const sql = fechamentoNoPeriodoSelect(18, WHERE, "2026-09-01", "2026-09-30");
    expect(sql).toContain(`te."type" = 'closed'`);
    expect(sql).toContain(`LEFT JOIN "TicketCloseReasons" cr`);
    expect(sql).toContain(`coalesce(cr."outcome", 'neutro')`);
    expect(sql).toContain(`FILTER (WHERE f."outcome" = 'ganho')`);
  });

  it("fechamento: card na coluna de fechamento sem motivo é GANHO — a mesma régua do cartão de campanha (09/10/2026)", () => {
    const sql = fechamentoNoPeriodoSelect(18, WHERE, "2026-10-01", "2026-10-08");
    expect(sql).toContain(`WHEN fc."ticketId" IS NOT NULL THEN 'ganho'`);
    expect(sql).toContain(`FROM "TicketTags" tt`);
    expect(sql).toContain(`'wonByColumn', count(DISTINCT f."ticketId") FILTER (WHERE f."pelaColuna")`);
    // motivo Perda explícito continua perda mesmo na coluna
    expect(sql).toContain(`WHEN motivo."outcome" IN ('ganho','perda') THEN motivo."outcome"`);
    // finalizado = evento closed OU entrou na coluna de fechamento no período (UNION)
    expect(sql).toContain(`te."type" = 'closed'`);
    expect(sql).toMatch(/UNION\s+SELECT tt\."ticketId"\s+FROM "TicketTags" tt/);
    expect(sql).toContain(`tt."createdAt" >= '2026-10-01 00:00:00-03:00'`);
    expect(sql).toContain(`tg."id" = pt."closedTagId"`);
  });
});

describe("resumo", () => {
  it("separa FixIA (campo) de equipe (só coluna) e divide pela conversa", () => {
    const r = resumirAgendamentoNoPeriodo({ total: "101", pelaFixia: "95", soIa: "40" });
    expect(r).toEqual({ total: 101, byAgent: 95, byTeam: 6, aiOnly: 40 });
    expect(taxaPorAtividade(r, 431)).toBe(23.4);
    expect(taxaPorAtividade(r, 0)).toBeNull();
    expect(taxaPorAtividade(r, null)).toBeNull();
    expect(resumirAgendamentoNoPeriodo(null)).toBeNull();
  });

  it("fechamento: taxa = ganho ÷ (ganho + perda); sem classificados = null", () => {
    expect(resumirFechamentoNoPeriodo({ closed: "54", withReason: "50", won: "12", lost: "36", neutral: "2" })).toEqual({ closed: 54, withReason: 50, won: 12, lost: 36, neutral: 2, wonByColumn: 0, rate: 25 });
    // 5 ganhos com motivo + 7 só pela coluna = 12 ganhos; a taxa usa os 12
    expect(resumirFechamentoNoPeriodo({ closed: "160", withReason: "155", won: "12", lost: "150", neutral: "0", wonByColumn: "7" })).toMatchObject({ won: 12, wonByColumn: 7, rate: 7.4 });
    expect(resumirFechamentoNoPeriodo({ closed: "3", withReason: "0", won: "0", lost: "0", neutral: "0" }).rate).toBeNull();
    expect(resumirFechamentoNoPeriodo(undefined)).toBeNull();
  });
});

describe("agendaram só com a FixIA (08/10/2026)", () => {
  it("é 'nenhuma resposta humana', não 'ticket sem dono'", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { agendamentoNoPeriodoSelect } = require("../agendamentoNoPeriodo");
    const sql = agendamentoNoPeriodoSelect(9, "1=1", "2026-10-01", "2026-10-07");
    expect(sql).not.toContain(`FILTER (WHERE ev."userId" IS NULL)`);
    expect(sql).toContain(`m."origin" IN ('user','phone')`);
    expect(sql).toContain(`NOT m."importedHistory"`);
    expect(sql).toContain(`m."companyId" = 9`);
  });
});
