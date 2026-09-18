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

  it("lê o rótulo que o AGENTE grava: dia da semana, dd/mm sem ano, 'às hh:mm'", () => {
    const agora = new Date(2026, 8, 18, 10, 0); // 18/09/2026
    const d = dataAgendada("sexta, 25/09 às 14:00", agora);
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(8);
    expect(d?.getDate()).toBe(25);
    expect(d?.getHours()).toBe(14);
  });

  it("sem ano, dd/mm que já passou é o ano que vem — agendamento é para a frente", () => {
    const agora = new Date(2026, 11, 20); // 20/12/2026
    expect(dataAgendada("sexta, 11/07 às 14:00", agora)?.getFullYear()).toBe(2027);
    expect(dataAgendada("terça, 22/12 às 09:00", agora)?.getFullYear()).toBe(2026);
  });

  it("agenda por período: fica com o dia, sem inventar hora", () => {
    const agora = new Date(2026, 8, 18);
    const d = dataAgendada("quinta, 24/09 de manhã", agora);
    expect(d?.getDate()).toBe(24);
    expect(d?.getHours()).toBe(0);
    expect(dataAgendada("quinta, 24/09 à tarde", agora)?.getDate()).toBe(24);
  });

  it("o que não dá para ler vira null — nunca a data de hoje", () => {
    expect(dataAgendada("")).toBeNull();
    expect(dataAgendada("amanhã de tarde")).toBeNull();
    expect(dataAgendada(undefined)).toBeNull();
  });
});
