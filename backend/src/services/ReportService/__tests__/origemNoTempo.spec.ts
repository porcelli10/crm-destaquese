// A origem no tempo (2026-10-20): por dia, quem voltou por anúncio e o ritmo.
import {
  origemPorDiaSelect,
  voltaramSelect,
  ultimoLeadSelect,
  resumirUltimoLead,
  resumirVoltaram,
  resumirOrigemPorDia
} from "../origemNoTempo";

describe("resumirUltimoLead — o alerta de queda", () => {
  it("a Meta da IBTECH em 20/10: 4 na semana contra 34 de média → caiu", () => {
    const [r] = resumirUltimoLead([
      { plataforma: "meta", ultimo: "2026-10-20T13:37:07Z", ult7: "4", ant28: "136" }
    ]);
    expect(r).toMatchObject({ platform: "meta", last7d: 4, weeklyAverageBefore: 34, dropped: true });
  });

  it("o Google da mesma data subiu, e não avisa", () => {
    const [r] = resumirUltimoLead([{ plataforma: "google", ult7: 45, ant28: 111 }]);
    expect(r.dropped).toBe(false);
  });

  it("volume pequeno nunca avisa, mesmo zerando", () => {
    const [r] = resumirUltimoLead([{ plataforma: "site", ult7: 0, ant28: 30 }]);
    expect(r.weeklyAverageBefore).toBe(7.5);
    expect(r.dropped).toBe(false);
  });
});

describe("os formatos", () => {
  it("sem data inicial não existe cliente antigo: nulo, nunca zero", () => {
    expect(voltaramSelect("1=1")).toContain("NULL::json");
    expect(resumirVoltaram(null)).toBeNull();
  });

  it("o dia separa Meta, Google, outras e sem origem", () => {
    expect(
      resumirOrigemPorDia([{ dia: "2026-10-01", meta: "7", google: "2", outras: "0", sem_origem: "12" }])
    ).toEqual([{ date: "2026-10-01", meta: 7, google: 2, other: 0, none: 12 }]);
  });
});

describe("o SQL que chega ao driver", () => {
  const todos = () => [
    origemPorDiaSelect(),
    voltaramSelect(`"Ticket"."companyId" = 9`, "2026-10-01", "2026-10-20"),
    ultimoLeadSelect(9)
  ];

  it("não sobra :nome para o Sequelize trocar (os casts ::json e ::date são do Postgres)", () => {
    for (const sql of todos()) {
      expect(sql.replace(/::(json|date)/g, "")).not.toMatch(/:[a-z]/i);
    }
  });

  it("o ritmo é escopado pela empresa e pela régua da tela", () => {
    const sql = ultimoLeadSelect(9);
    expect(sql).toContain(`tk."companyId" = 9`);
    expect(sql).toContain(`NOT tk."importedHistory"`);
    expect(sql).toContain("THEN 'meta'");
  });

  it("cliente antigo é quem abriu ANTES do período e voltou DENTRO dele", () => {
    const sql = voltaramSelect(`"Ticket"."companyId" = 9`, "2026-10-01", "2026-10-20");
    expect(sql).toContain(`"Ticket"."createdAt" < '2026-10-01 00:00:00-03:00'`);
    expect(sql).toContain(`x."em" >= '2026-10-01 00:00:00-03:00'`);
    expect(sql).toContain(`x."em" <= '2026-10-20 23:59:59.999-03:00'`);
  });
});
