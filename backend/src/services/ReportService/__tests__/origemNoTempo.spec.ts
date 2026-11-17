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

/**
 * Os detalhes do aviso (2026-11-17). A série é a da Meta da IBTECH: ~3 por dia
 * em setembro, parada de 07/10 a 19/10, ~45 por dia de 20/10 a 08/11, e quase
 * nada de 09/11 em diante. Hoje é 17/11.
 */
describe("resumirUltimoLead — os detalhes da queda", () => {
  const dia = (iso: string, mais: number) =>
    new Date(Date.parse(`${iso}T00:00:00Z`) + mais * 86400000).toISOString().slice(0, 10);

  const serie = (de: string, ate: string, n: number) => {
    const dias = [];
    for (let d = de; d <= ate; d = dia(d, 1)) dias.push({ dia: d, n });
    return dias.filter(x => x.n > 0);
  };

  const ibtech = (extra: any = {}) => ({
    plataforma: "meta",
    ultimo: "2026-11-13T14:08:11Z",
    ult7: "3",
    ant28: "847",
    hoje: "2026-11-17",
    mes_atual: "350",
    mes_passado: "586",
    mes_passado_ate_o_dia: "90",
    dias: [
      ...serie("2026-08-20", "2026-10-06", 3),
      ...serie("2026-10-20", "2026-11-08", 45),
      { dia: "2026-11-09", n: 7 },
      { dia: "2026-11-11", n: 1 },
      { dia: "2026-11-12", n: 1 },
      { dia: "2026-11-13", n: 1 }
    ],
    campanhas: [
      { rotulo: "TROCA DE VIDRO", ult7: "1", ant28: "404" },
      { rotulo: "JBL QUEBRADA", ult7: "1", ant28: "160" },
      { rotulo: "NOTEBOOK", ult7: "0", ant28: "130" }
    ],
    ...extra
  });

  it("diz o dia em que caiu, há quantos dias e quantos leads a menos", () => {
    const [r] = resumirUltimoLead([ibtech()]) as any[];
    expect(r).toMatchObject({
      dropped: true,
      stoppedOn: "2026-11-09",
      daysStopped: 8,
      missedLast7d: 209
    });
  });

  it("acha a queda anterior (07/10) e não conta a atual duas vezes", () => {
    const [r] = resumirUltimoLead([ibtech()]) as any[];
    expect(r.previousDrops).toBe(1);
    expect(r.previousStoppedOn).toBe("2026-10-07");
  });

  it("todos os anúncios pararam juntos: a causa é a conta, não o criativo", () => {
    const [r] = resumirUltimoLead([ibtech()]) as any[];
    expect(r.campaigns).toMatchObject({ active: 3, dropped: 3 });
    expect(r.campaigns.top).toEqual({
      label: "TROCA DE VIDRO",
      weeklyAverageBefore: 101,
      last7d: 1
    });
  });

  it("um anúncio só parou e os outros seguem: aponta o anúncio", () => {
    const [r] = resumirUltimoLead([
      ibtech({
        campanhas: [
          { rotulo: "TROCA DE VIDRO", ult7: "0", ant28: "700" },
          { rotulo: "JBL QUEBRADA", ult7: "30", ant28: "120" }
        ]
      })
    ]) as any[];
    expect(r.campaigns).toMatchObject({ active: 2, dropped: 1 });
    expect(r.campaigns.top.label).toBe("TROCA DE VIDRO");
  });

  it("com uma campanha só não afirma nada sobre 'todas'", () => {
    const [r] = resumirUltimoLead([
      ibtech({ campanhas: [{ rotulo: "ÚNICA", ult7: "0", ant28: "847" }] })
    ]) as any[];
    expect(r.campaigns).toBeNull();
  });

  /**
   * Loja de 4 leads por dia (empresa 75, medido em 17/11): na parada ainda
   * pinga um lead ou outro, e um lead já é um quarto do dia normal. Datar por
   * "último dia normal" dizia "caiu ontem" e contava a mesma queda de novo
   * como anterior.
   */
  it("volume baixo com lead pingando: data a queda inteira, uma vez só", () => {
    const pingando = ["2026-11-09", "2026-11-11", "2026-11-12", "2026-11-14", "2026-11-15", "2026-11-17"];
    const [r] = resumirUltimoLead([
      ibtech({
        ult7: "5",
        ant28: "112",
        dias: [
          ...serie("2026-08-20", "2026-11-08", 4),
          ...pingando.map(d => ({ dia: d, n: 1 }))
        ],
        campanhas: []
      })
    ]) as any[];
    expect(r.dropped).toBe(true);
    expect(r.stoppedOn).toBe("2026-11-09");
    expect(r.daysStopped).toBe(8);
    expect(r.previousDrops).toBe(0);
  });

  it("sem série de dias não inventa data", () => {
    const [r] = resumirUltimoLead([ibtech({ dias: null })]) as any[];
    expect(r.stoppedOn).toBeNull();
    expect(r.daysStopped).toBeNull();
    expect(r.missedLast7d).toBe(209);
  });

  it("o mês vai para toda origem; os detalhes, só para a que caiu", () => {
    const [r] = resumirUltimoLead([
      { plataforma: "google", ult7: "56", ant28: "174", hoje: "2026-11-17",
        mes_atual: "100", mes_passado: "213", mes_passado_ate_o_dia: "114" }
    ]) as any[];
    expect(r.dropped).toBe(false);
    expect(r.month).toEqual({ current: 100, previousSamePeriod: 114, previousFull: 213 });
    expect(r.stoppedOn).toBeUndefined();
    expect(r.campaigns).toBeUndefined();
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

  it("lê 120 dias para os detalhes, mas o número do aviso continua nos 35", () => {
    const sql = ultimoLeadSelect(9);
    expect(sql).toContain("interval '120 days'");
    expect(sql).toMatch(
      /<= now\(\) - interval '7 days'\s+AND z\."createdAt" > now\(\) - interval '35 days'\) AS ant28/
    );
    expect(sql).toContain(`HAVING max(z."createdAt") > now() - interval '35 days'`);
    expect(sql).toContain("AT TIME ZONE 'America/Sao_Paulo'");
  });

  it("cliente antigo é quem abriu ANTES do período e voltou DENTRO dele", () => {
    const sql = voltaramSelect(`"Ticket"."companyId" = 9`, "2026-10-01", "2026-10-20");
    expect(sql).toContain(`"Ticket"."createdAt" < '2026-10-01 00:00:00-03:00'`);
    expect(sql).toContain(`x."em" >= '2026-10-01 00:00:00-03:00'`);
    expect(sql).toContain(`x."em" <= '2026-10-20 23:59:59.999-03:00'`);
  });
});
