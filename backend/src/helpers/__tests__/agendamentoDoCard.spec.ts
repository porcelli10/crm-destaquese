import {
  dataAgendada,
  ehCampoDeAgendamento,
  ehColunaDeAgendamento
} from "../agendamentoDoCard";

describe("os dois sinais de agendamento", () => {
  it("reconhece o campo e a coluna sem ligar para maiúscula e espaço", () => {
    expect(ehCampoDeAgendamento("Data de agendamento")).toBe(true);
    expect(ehCampoDeAgendamento("  DATA  DE AGENDAMENTO ")).toBe(true);
    expect(ehColunaDeAgendamento("Agendado")).toBe(true);
    expect(ehColunaDeAgendamento("AGENDADO ")).toBe(true);
  });

  it("não confunde com nomes parecidos — a régua é a do relatório", () => {
    expect(ehCampoDeAgendamento("Data")).toBe(false);
    expect(ehColunaDeAgendamento("Agendamento")).toBe(false);
    expect(ehColunaDeAgendamento("Não compareceu")).toBe(false);
    expect(ehColunaDeAgendamento(null)).toBe(false);
  });
});

describe("dataAgendada", () => {
  it("lê ISO e dd/mm/aaaa, com e sem hora", () => {
    expect(dataAgendada("2026-09-20T14:00:00")?.getHours()).toBe(14);
    expect(dataAgendada("20/09/2026")?.getDate()).toBe(20);
    expect(dataAgendada("20/09/2026 14:30")?.getMinutes()).toBe(30);
    expect(dataAgendada("20/09/2026 às 14h")?.getHours()).toBe(14);
  });

  it("o que não dá para ler vira null — nunca a data de hoje", () => {
    expect(dataAgendada("")).toBeNull();
    expect(dataAgendada("amanhã de tarde")).toBeNull();
    expect(dataAgendada(undefined)).toBeNull();
  });
});
