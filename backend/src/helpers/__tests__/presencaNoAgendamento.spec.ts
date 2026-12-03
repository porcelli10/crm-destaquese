import {
  acaoDaPresenca,
  ehColunaDeAgendamento,
  ehColunaDeFalta,
  horaDoBrasil,
  horarioDoAgendamento,
  toleranciaEmMinutos
} from "../presencaNoAgendamento";

// 02/12/2026 às 13:00 no Brasil = 16:00 UTC
const agora = new Date("2026-12-02T16:00:00Z");

describe("horarioDoAgendamento", () => {
  it("lê o rótulo do agente com -03:00 explícito", () => {
    expect(horarioDoAgendamento("quarta, 02/12 às 14:00", agora)?.toISOString()).toBe(
      "2026-12-02T17:00:00.000Z"
    );
    expect(horarioDoAgendamento("02/12/2026 9h", agora)?.toISOString()).toBe(
      "2026-12-02T12:00:00.000Z"
    );
    expect(horarioDoAgendamento("02/12 14:30", agora)?.toISOString()).toBe(
      "2026-12-02T17:30:00.000Z"
    );
  });

  it("período vence no fim dele: manhã 12:00, tarde 18:00", () => {
    expect(horarioDoAgendamento("quinta, 03/12 de manhã", agora)?.toISOString()).toBe(
      "2026-12-03T15:00:00.000Z"
    );
    expect(horarioDoAgendamento("03/12 à tarde", agora)?.toISOString()).toBe(
      "2026-12-03T21:00:00.000Z"
    );
  });

  it("só data, sem hora nem período, não é horário", () => {
    expect(horarioDoAgendamento("03/12", agora)).toBeNull();
    expect(horarioDoAgendamento("2026-12-03", agora)).toBeNull();
    expect(horarioDoAgendamento("", agora)).toBeNull();
    expect(horarioDoAgendamento("amanhã cedo", agora)).toBeNull();
  });

  it("sem ano, fica com o ano mais perto de agora", () => {
    const fimDoAno = new Date("2026-12-30T15:00:00Z");
    expect(horarioDoAgendamento("02/01 às 10:00", fimDoAno)?.toISOString()).toBe(
      "2027-01-02T13:00:00.000Z"
    );
    const comecoDoAno = new Date("2027-01-02T15:00:00Z");
    expect(horarioDoAgendamento("30/12 às 10:00", comecoDoAno)?.toISOString()).toBe(
      "2026-12-30T13:00:00.000Z"
    );
  });

  it("recusa dia que não existe", () => {
    expect(horarioDoAgendamento("31/02/2027 às 10:00", agora)).toBeNull();
    expect(horarioDoAgendamento("02/12 às 25:00", agora)).toBeNull();
  });

  it("ISO sem fuso é hora do Brasil; com fuso, vale o fuso", () => {
    expect(horarioDoAgendamento("2026-12-02T14:00", agora)?.toISOString()).toBe(
      "2026-12-02T17:00:00.000Z"
    );
    expect(horarioDoAgendamento("2026-12-02T14:00:00Z", agora)?.toISOString()).toBe(
      "2026-12-02T14:00:00.000Z"
    );
  });
});

describe("acaoDaPresenca", () => {
  const horario = new Date("2026-12-02T17:00:00Z"); // 14:00 BR
  const desde = new Date("2026-12-01T00:00:00Z");

  it("move depois de hora + tolerância", () => {
    expect(
      acaoDaPresenca({ horario, toleranciaMin: 60, desde, agora: new Date("2026-12-02T18:00:00Z"), temPresenca: false })
    ).toBe("mover");
  });

  it("avisa nos 30 minutos antes de mover", () => {
    expect(
      acaoDaPresenca({ horario, toleranciaMin: 60, desde, agora: new Date("2026-12-02T17:30:00Z"), temPresenca: false })
    ).toBe("avisar");
    expect(
      acaoDaPresenca({ horario, toleranciaMin: 60, desde, agora: new Date("2026-12-02T17:29:00Z"), temPresenca: false })
    ).toBe("nada");
  });

  it("presença registrada não faz nada", () => {
    expect(
      acaoDaPresenca({ horario, toleranciaMin: 60, desde, agora: new Date("2026-12-03T00:00:00Z"), temPresenca: true })
    ).toBe("nada");
  });

  it("o passivo (limite antes de ligar a opção) fica quieto", () => {
    expect(
      acaoDaPresenca({
        horario,
        toleranciaMin: 60,
        desde: new Date("2026-12-02T18:30:00Z"),
        agora: new Date("2026-12-02T19:00:00Z"),
        temPresenca: false
      })
    ).toBe("nada");
  });

  it("sem horário ou sem a data de ativação, nada", () => {
    expect(acaoDaPresenca({ horario: null, toleranciaMin: 60, desde, temPresenca: false })).toBe("nada");
    expect(acaoDaPresenca({ horario, toleranciaMin: 60, desde: null, temPresenca: false })).toBe("nada");
  });
});

describe("auxiliares", () => {
  it("tolerância: padrão 60, entre 30 e 1440", () => {
    expect(toleranciaEmMinutos(undefined)).toBe(60);
    expect(toleranciaEmMinutos("abc")).toBe(60);
    expect(toleranciaEmMinutos("10")).toBe(30);
    expect(toleranciaEmMinutos("90")).toBe(90);
    expect(toleranciaEmMinutos("9999")).toBe(1440);
  });

  it("hora no Brasil", () => {
    expect(horaDoBrasil(new Date("2026-12-02T17:05:00Z"))).toBe("14:05");
  });

  it("colunas pelo papel, e pelo nome só sem papel", () => {
    expect(ehColunaDeAgendamento({ name: "Agendado", papel: null })).toBe(true);
    expect(ehColunaDeAgendamento({ name: "Visita marcada", papel: "scheduled" })).toBe(true);
    expect(ehColunaDeAgendamento({ name: "Agendado", papel: "other" })).toBe(false);
    expect(ehColunaDeFalta({ name: "NÃO COMPARECEU", papel: null })).toBe(true);
    expect(ehColunaDeFalta({ name: "Não compareceu", papel: "other" })).toBe(false);
    expect(ehColunaDeFalta({ name: "Faltou", papel: "no_show" })).toBe(true);
  });
});

describe("lerRegrasDaPresenca", () => {
  const { lerRegrasDaPresenca } = require("../presencaNoAgendamento");
  it("lê as regras gravadas", () => {
    expect(lerRegrasDaPresenca('[{"origem":10,"destino":11},{"origem":"20","destino":"21"}]')).toEqual([
      { origem: 10, destino: 11 },
      { origem: 20, destino: 21 }
    ]);
  });
  it("lixo, ausente e não-lista viram regra automática (vazio)", () => {
    expect(lerRegrasDaPresenca(null)).toEqual([]);
    expect(lerRegrasDaPresenca("{quebrado")).toEqual([]);
    expect(lerRegrasDaPresenca('{"origem":1}')).toEqual([]);
  });
  it("tira item incompleto, origem = destino e origem repetida", () => {
    expect(
      lerRegrasDaPresenca([
        { origem: 10 },
        { origem: 5, destino: 5 },
        { origem: 10, destino: 11 },
        { origem: 10, destino: 12 }
      ])
    ).toEqual([{ origem: 10, destino: 11 }]);
  });
});
