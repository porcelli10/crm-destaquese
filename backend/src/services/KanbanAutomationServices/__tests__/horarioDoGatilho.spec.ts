import {
  horarioDoGatilho,
  horarioPorExtenso,
  janelaPorHorario
} from "../prazoDaColuna";

const h = { dias: 1, hora: 8, minuto: 0 };
// valeDesde bem no passado: só a ponta de cima importa nestes casos
const antigo = new Date("2026-01-01T00:00:00Z");

const dispara = (entrada: string, agora: string, valeDesde = antigo) => {
  const j = janelaPorHorario(h, valeDesde, new Date(agora));
  const t = new Date(entrada).getTime();
  return t >= j.entrouDepoisDe.getTime() && t <= j.entrouAte.getTime();
};

describe("horário fixo do gatilho Tempo na Coluna", () => {
  it("lê HH:MM e dias, e recusa o resto", () => {
    expect(horarioDoGatilho({ atTime: "08:00", afterDays: 1 })).toEqual(h);
    expect(horarioDoGatilho({ atTime: "8:00", afterDays: 1 })).toBeNull();
    expect(horarioDoGatilho({ atTime: "08:00", afterDays: 0 })).toBeNull();
    expect(horarioDoGatilho({ atTime: "08:00" })).toBeNull();
    expect(horarioDoGatilho({ minutes: 60 })).toBeNull();
  });

  it("entrou às 23h (Brasil): dispara às 08:00 do dia seguinte, não antes", () => {
    // 23h de 10/11 no Brasil = 02:00Z de 11/11
    const entrada = "2026-11-11T02:00:00Z";
    expect(dispara(entrada, "2026-11-11T10:59:00Z")).toBe(false); // 07:59 BR
    expect(dispara(entrada, "2026-11-11T11:00:00Z")).toBe(true); // 08:00 BR
  });

  it("entrou às 07h: o 'dia seguinte' é o dia seguinte mesmo, não às 08h de hoje", () => {
    const entrada = "2026-11-10T10:00:00Z"; // 07:00 BR de 10/11
    expect(dispara(entrada, "2026-11-10T11:30:00Z")).toBe(false); // 08:30 BR do mesmo dia
    expect(dispara(entrada, "2026-11-11T11:00:00Z")).toBe(true);
  });

  it("a virada do dia é a do BRASIL: 22h BR (01:00Z do dia seguinte)", () => {
    const entrada = "2026-11-11T01:00:00Z"; // 22h BR de 10/11
    expect(dispara(entrada, "2026-11-11T11:00:00Z")).toBe(true); // 08:00 BR de 11/11
  });

  it("o passivo fica quieto: devido antes de a regra valer não dispara", () => {
    const valeDesde = new Date("2026-11-18T15:00:00Z"); // 12h BR de 18/11
    // entrou 10/11: devido 11/11 08:00, antes da regra
    expect(dispara("2026-11-10T15:00:00Z", "2026-11-18T16:00:00Z", valeDesde)).toBe(false);
    // entrou 18/11 às 13h BR: devido 19/11 08:00
    expect(dispara("2026-11-18T16:00:00Z", "2026-11-19T11:00:00Z", valeDesde)).toBe(true);
  });

  it("escreve por extenso", () => {
    expect(horarioPorExtenso(h)).toBe("no dia seguinte às 08:00");
    expect(horarioPorExtenso({ dias: 2, hora: 9, minuto: 30 })).toBe("2 dias depois às 09:30");
  });
});
