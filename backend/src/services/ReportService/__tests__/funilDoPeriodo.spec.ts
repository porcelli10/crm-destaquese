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
  });

  it("fechou = coluna de fechamento (sem Perda) OU motivo Ganho; valor não entra", () => {
    expect(FECHOU_SQL("a")).toBe(`((a."naColuna" AND a.motivo IS DISTINCT FROM 'perda') OR a.motivo = 'ganho')`);
    expect(funilSelect()).not.toContain(`"value"`);
    expect(funilSelect()).toContain(`'wonScheduled', count(*) FILTER (WHERE a.agendou AND`);
  });

  it("resumo: as três taxas sobre a mesma coorte", () => {
    expect(resumirFunil({ arrived: "401", scheduled: "71", won: "37", wonScheduled: "13", wonByColumn: "32", wonAiOnly: "9", lost: "118" })).toEqual({
      arrived: 401, scheduled: 71, won: 37, wonScheduled: 13, wonByColumn: 32, wonAiOnly: 9, lost: 118,
      scheduledRate: 17.7, wonRate: 9.2, wonOfScheduledRate: 18.3
    });
    expect(resumirFunil({ arrived: "0", scheduled: "0", won: "0", wonScheduled: "0" })).toMatchObject({ scheduledRate: null, wonRate: null, wonOfScheduledRate: null });
    expect(resumirFunil(null)).toBeNull();
  });
});
