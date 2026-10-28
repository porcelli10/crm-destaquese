import { atrasoAteOHorario, autorDoAgendamento } from "../envioAgendado";

describe("o envio agendado sai NA HORA marcada", () => {
  const agora = new Date("2026-10-28T20:25:00Z");

  it("espera até o horário (antes: 40 s fixos, saía ~5 min adiantado)", () => {
    expect(atrasoAteOHorario(new Date("2026-10-28T20:30:00Z"), agora)).toBe(5 * 60 * 1000);
    expect(atrasoAteOHorario("2026-10-28T20:25:40.000Z", agora)).toBe(40 * 1000);
  });

  it("horário já passado sai na hora, nunca com atraso negativo", () => {
    expect(atrasoAteOHorario(new Date("2026-10-28T20:24:00Z"), agora)).toBe(0);
  });
});

describe("quem assina o envio agendado", () => {
  it("da tela: o atendente que agendou", () => {
    expect(autorDoAgendamento(246)).toEqual({ origin: "user", userId: 246 });
  });

  it("da API (userId nulo): system — o agente que agendou não se pausa com ela", () => {
    expect(autorDoAgendamento(null)).toEqual({ origin: "system" });
    expect(autorDoAgendamento(undefined)).toEqual({ origin: "system" });
  });
});
