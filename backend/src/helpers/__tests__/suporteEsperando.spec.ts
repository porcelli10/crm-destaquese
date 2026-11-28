import {
  EXPEDIENTE_PADRAO,
  horaDeAvisarSuporte,
  inicioDaEspera,
  mensagemDoAvisoSuporte,
  minutosDoAvisoSuporte
} from "../suporteEsperando";

// 2026-11-30 é segunda. Horários em Brasília (UTC-3).
const brt = (iso: string) => new Date(`${iso}-03:00`).getTime();

describe("minutosDoAvisoSuporte", () => {
  it("sem Setting = 15 (ligado por padrão)", () => {
    expect(minutosDoAvisoSuporte(undefined)).toBe(15);
    expect(minutosDoAvisoSuporte(null)).toBe(15);
    expect(minutosDoAvisoSuporte("")).toBe(15);
  });
  it("0 ou lixo = desligado; teto de 240", () => {
    expect(minutosDoAvisoSuporte("0")).toBeNull();
    expect(minutosDoAvisoSuporte("abc")).toBeNull();
    expect(minutosDoAvisoSuporte("30")).toBe(30);
    expect(minutosDoAvisoSuporte("999")).toBe(240);
  });
});

describe("horaDeAvisarSuporte", () => {
  it("sem expediente cadastrado usa seg–sex 8–18 e sáb 8–12", () => {
    expect(horaDeAvisarSuporte([], brt("2026-11-30T10:00:00"))).toBe(true);
    expect(horaDeAvisarSuporte([], brt("2026-11-30T03:00:00"))).toBe(false);
    expect(horaDeAvisarSuporte([], brt("2026-11-28T15:00:00"))).toBe(false); // sábado à tarde
    expect(horaDeAvisarSuporte([], brt("2026-11-29T10:00:00"))).toBe(false); // domingo
    expect(EXPEDIENTE_PADRAO).toHaveLength(6);
  });
  it("com expediente da empresa, vale o dela", () => {
    const domingo = [{ weekdayEn: "sunday", startTime: "09:00", endTime: "13:00" }];
    expect(horaDeAvisarSuporte(domingo, brt("2026-11-29T10:00:00"))).toBe(true);
    expect(horaDeAvisarSuporte(domingo, brt("2026-11-30T10:00:00"))).toBe(false);
  });
});

describe("inicioDaEspera", () => {
  const entrou = new Date("2026-11-30T13:00:00Z");
  it("pergunta antes da transferência: conta da entrada no Suporte", () => {
    expect(inicioDaEspera(entrou, new Date("2026-11-30T12:58:00Z"))).toEqual(entrou);
  });
  it("cliente voltou a falar depois da resposta humana: conta da fala nova", () => {
    const nova = new Date("2026-11-30T15:00:00Z");
    expect(inicioDaEspera(entrou, nova)).toEqual(nova);
  });
});

it("mensagem do aviso", () => {
  expect(mensagemDoAvisoSuporte(15)).toBe("Cliente na aba Suporte sem resposta da equipe há 15 min");
});
