import { funilCte, funilSelect, resumirFunil, FECHOU_SQL } from "../funilDoPeriodo";

describe("funil de coorte do período (09/10/2026)", () => {
  it("lê a CTE agend e a coluna de fechamento do funil", () => {
    const sql = funilCte("filtered", 60);
    expect(sql).toContain(`LEFT JOIN agend ag ON ag."ticketId" = f."id"`);
    expect(sql).toContain(`LEFT JOIN env   e  ON e."ticketId"  = f."id"`);
    expect(funilSelect()).toContain(`'wonAiOnly',    count(*) FILTER (WHERE a."soIa" AND`);
    expect(sql).toContain(`"TicketCloseReasons" cr`);
    expect(sql).toContain(`p."closedTagId"`);
    expect(sql).toContain(`tg."companyId" = 60`);
    // sem período, "fechou no período" é false; com período, lê a janela da entrada na coluna e do evento
    expect(sql).toContain(`false AS "fechouNoPeriodo"`);
    const comJanela = funilCte("filtered", 60, "2026-10-01", "2026-10-08");
    expect(comJanela).toContain(`tt."createdAt" >= '2026-10-01 00:00:00-03:00'`);
    expect(comJanela).toContain(`te."createdAt" <= '2026-10-08 23:59:59.999-03:00'`);
    expect(funilSelect()).toContain(`'wonInPeriod',  count(*) FILTER (WHERE a."fechouNoPeriodo"`);
    // no-show pelo EVENTO de coluna (a etiqueta sai quando o card avança); remarcou = voltou a "Agendado" depois da falta
    expect(sql).toContain(`lower(btrim(te."payload"->>'toTagName')) ~ 'n[ãa]o compareceu'`);
    // no-show pelo PAPEL da coluna de destino (toTagId), nome como fallback
    expect(sql).toContain(`tgev."papel" = 'no_show'`);
    // coluna com papel 'lost' é perda mesmo sem motivo
    expect(sql).toContain(`tgl."papel" = 'lost'`);
    expect(sql).toContain(`WHEN fl."ticketId" IS NOT NULL AND`);
    expect(sql).toContain(`AND re."createdAt" > ns."primeira"`);
    expect(funilSelect()).toContain(`'noShowRescheduled', count(*) FILTER (WHERE a."reagendou")`);
    // no-show só entre quem agendou (IBTECH move para "Não compareceu" quem sumiu sem marcar)
    expect(sql).toContain(`(ns."ticketId" IS NOT NULL AND coalesce(ag."agendou", false)) AS "noShow"`);
    expect(sql).not.toContain(`OR ns."ticketId" IS NOT NULL) AS agendou`);
  });

  it("lead qualificado = etiqueta COMUM de nome exato QUALIFICADO (não a coluna 'Qualificado' do Kanban)", () => {
    const sql = funilCte("filtered", 60);
    expect(sql).toContain(`qtg."companyId" = 60`);
    expect(sql).toContain(`AND qtg."kanban" = 0 AND qtg."name" = 'QUALIFICADO') AS "qualificado"`);
    expect(funilSelect()).toContain(`'qualifiedScheduled', count(*) FILTER (WHERE a."qualificado" AND a.agendou)`);
    expect(funilSelect()).toContain(`'qualifiedWalkIn',    count(*) FILTER (WHERE a."qualificado" AND a."vaiSemAgendar" AND NOT a.agendou)`);
  });

  it("fechou = coluna de fechamento (sem Perda) OU motivo Ganho; valor não entra", () => {
    expect(FECHOU_SQL("a")).toBe(`((a."naColuna" AND a.motivo IS DISTINCT FROM 'perda') OR a.motivo = 'ganho')`);
    expect(funilSelect()).not.toContain(`"value"`);
    expect(funilSelect()).toContain(`'wonScheduled', count(*) FILTER (WHERE a.agendou AND`);
  });

  it("resumo: as três taxas sobre a mesma coorte", () => {
    expect(resumirFunil({ arrived: "401", scheduled: "71", won: "37", wonScheduled: "13", wonByColumn: "32", wonAiOnly: "9", wonInPeriod: "30", lost: "118", noShow: "6", noShowWon: "1", noShowRescheduled: "2", walkIn: "20", walkInWon: "5", walkInByTeam: "7", buyIntent: "40", buyIntentWon: "8", qualified: "200", qualifiedScheduled: "50", qualifiedWalkIn: "10", qualifiedWon: "21" })).toEqual({
      arrived: 401, scheduled: 71, won: 37, wonScheduled: 13, wonByColumn: 32, wonAiOnly: 9, wonInPeriod: 30, lost: 118,
      noShow: 6, noShowWon: 1, noShowRescheduled: 2, noShowRate: 8.5, lostRate: 29.4,
      scheduledRate: 17.7, wonRate: 9.2, wonOfScheduledRate: 18.3, walkIn: 20, walkInWon: 5, walkInByTeam: 7, walkInRate: 5,
      buyIntent: 40, buyIntentWon: 8, buyIntentRate: 10,
      qualified: 200, qualifiedScheduled: 50, qualifiedWalkIn: 10, qualifiedWon: 21,
      qualifiedRate: 49.9, qualifiedScheduledRate: 25, qualifiedWonRate: 10.5
    });
    // sem lead etiquetado (período antes de 28/10/2026, ou empresa sem o agente): taxas nulas, não zero
    expect(resumirFunil({ arrived: "50", scheduled: "5", won: "2", wonScheduled: "1" })).toMatchObject({ qualified: 0, qualifiedRate: 0, qualifiedScheduledRate: null, qualifiedWonRate: null });
    expect(resumirFunil({ arrived: "0", scheduled: "0", won: "0", wonScheduled: "0" })).toMatchObject({ scheduledRate: null, wonRate: null, wonOfScheduledRate: null });
    expect(resumirFunil(null)).toBeNull();
  });
});
