import {
  liberadoParaEnviarEm,
  dentroDoExpediente,
  expedienteConfigurado,
  proximaAbertura
} from "../horarioDeExpediente";

// Segunda a sexta, 09:00–18:00; sábado 09:00–12:00; domingo fechado.
const COMERCIAL = [
  { weekdayEn: "monday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "tuesday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "wednesday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "thursday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "friday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "saturday", startTime: "09:00", endTime: "12:00" },
  { weekdayEn: "sunday", startTime: "", endTime: "" }
];

// 2026-09-18 é sexta-feira. Instantes em UTC; o Brasil está 3 h atrás.
const sexta = (hhmmBrasil: string) =>
  Date.parse(`2026-09-18T${hhmmBrasil}:00-03:00`);

describe("expedienteConfigurado", () => {
  it("vazio, ausente ou só com horários em branco não conta", () => {
    expect(expedienteConfigurado([])).toBe(false);
    expect(expedienteConfigurado(undefined)).toBe(false);
    expect(
      expedienteConfigurado([{ weekdayEn: "monday", startTime: "", endTime: "" }])
    ).toBe(false);
  });

  it("um dia preenchido basta", () => {
    expect(expedienteConfigurado(COMERCIAL)).toBe(true);
  });

  it("faixa invertida é 'fechado', não um expediente que nunca acontece", () => {
    expect(
      expedienteConfigurado([
        { weekdayEn: "monday", startTime: "18:00", endTime: "09:00" }
      ])
    ).toBe(false);
  });
});

describe("dentroDoExpediente", () => {
  it("sem expediente configurado responde SEMPRE dentro", () => {
    expect(dentroDoExpediente([], sexta("03:00"))).toBe(true);
  });

  it("dentro da faixa do dia", () => {
    expect(dentroDoExpediente(COMERCIAL, sexta("09:00"))).toBe(true);
    expect(dentroDoExpediente(COMERCIAL, sexta("14:30"))).toBe(true);
    expect(dentroDoExpediente(COMERCIAL, sexta("18:00"))).toBe(true);
  });

  it("antes de abrir e depois de fechar", () => {
    expect(dentroDoExpediente(COMERCIAL, sexta("08:59"))).toBe(false);
    expect(dentroDoExpediente(COMERCIAL, sexta("18:01"))).toBe(false);
  });

  /*
   * O container roda em UTC. 21:00 no Brasil é 00:00 UTC do dia seguinte —
   * lido pelo relógio do processo, seria sábado de madrugada. É sexta às 21h,
   * loja fechada.
   */
  it("o dia e a hora são os do Brasil, não os do servidor", () => {
    const sexta21hBrasil = Date.parse("2026-09-19T00:00:00Z");
    expect(dentroDoExpediente(COMERCIAL, sexta21hBrasil)).toBe(false);

    // 10:00 no Brasil de sábado = 13:00Z; sábado abre até 12:00.
    expect(dentroDoExpediente(COMERCIAL, Date.parse("2026-09-19T13:00:00Z"))).toBe(true);
    // Domingo fechado.
    expect(dentroDoExpediente(COMERCIAL, Date.parse("2026-09-20T13:00:00Z"))).toBe(false);
  });
});

describe("proximaAbertura", () => {
  it("sem expediente configurado não há o que esperar", () => {
    expect(proximaAbertura([], sexta("03:00"))).toBeNull();
  });

  it("dentro do expediente é agora", () => {
    const agora = sexta("14:00");
    expect(proximaAbertura(COMERCIAL, agora)).toBe(agora);
  });

  it("antes de abrir: hoje, na abertura", () => {
    expect(proximaAbertura(COMERCIAL, sexta("07:30"))).toBe(sexta("09:00"));
  });

  it("depois de fechar na sexta: sábado às 09:00", () => {
    expect(proximaAbertura(COMERCIAL, sexta("19:00"))).toBe(
      Date.parse("2026-09-19T09:00:00-03:00")
    );
  });

  it("sábado depois do meio-dia pula o domingo e cai na segunda", () => {
    const sabado13h = Date.parse("2026-09-19T13:00:00-03:00");
    expect(proximaAbertura(COMERCIAL, sabado13h)).toBe(
      Date.parse("2026-09-21T09:00:00-03:00")
    );
  });

  it("só um dia na semana: espera até ele, mesmo que seja daqui a seis dias", () => {
    const soTerca = [{ weekdayEn: "tuesday", startTime: "10:00", endTime: "16:00" }];
    // Quarta 2026-09-16 às 11:00 → terça 2026-09-22 às 10:00.
    expect(proximaAbertura(soTerca, Date.parse("2026-09-16T11:00:00-03:00"))).toBe(
      Date.parse("2026-09-22T10:00:00-03:00")
    );
  });
});

describe("liberadoParaEnviarEm (silêncio do funil, 2026-10-23)", () => {
  // Brasília = UTC-3
  const brt = (iso: string) => Date.parse(`${iso}-03:00`);

  it("sem expediente: 08:00–20:59 sai já", () => {
    expect(liberadoParaEnviarEm([], brt("2026-10-23T08:00:00"))).toBe(brt("2026-10-23T08:00:00"));
    expect(liberadoParaEnviarEm([], brt("2026-10-23T20:59:00"))).toBe(brt("2026-10-23T20:59:00"));
  });

  it("sem expediente: de 21h em diante espera as 08:00 do dia seguinte", () => {
    expect(liberadoParaEnviarEm([], brt("2026-10-23T21:00:00"))).toBe(brt("2026-10-24T08:00:00"));
    expect(liberadoParaEnviarEm([], brt("2026-10-23T23:30:00"))).toBe(brt("2026-10-24T08:00:00"));
  });

  it("sem expediente: de madrugada espera as 08:00 do mesmo dia", () => {
    expect(liberadoParaEnviarEm([], brt("2026-10-24T00:10:00"))).toBe(brt("2026-10-24T08:00:00"));
    expect(liberadoParaEnviarEm(null, brt("2026-10-24T07:59:00"))).toBe(brt("2026-10-24T08:00:00"));
  });

  it("com expediente, manda o expediente da empresa", () => {
    const seg = [{ weekdayEn: "monday", startTime: "09:00", endTime: "18:00" }];
    // sexta 23h → segunda 09:00
    expect(liberadoParaEnviarEm(seg, brt("2026-10-23T23:00:00"))).toBe(brt("2026-10-26T09:00:00"));
    expect(liberadoParaEnviarEm(seg, brt("2026-10-26T10:00:00"))).toBe(brt("2026-10-26T10:00:00"));
  });
});
