import {
  estaNaHora,
  gatilhoRecorrente,
  recorrenciaValida
} from "../recorrencia";

// Sábado 2026-09-19. Instantes no fuso do Brasil.
const sabado = (hhmm: string) => Date.parse(`2026-09-19T${hhmm}:00-03:00`);
const sexta = (hhmm: string) => Date.parse(`2026-09-18T${hhmm}:00-03:00`);

const todoSabado9h = { type: "recurring" as const, weekdays: ["saturday"], time: "09:00" };

describe("gatilhoRecorrente / recorrenciaValida", () => {
  it("acha o gatilho na lista e exige dia e horário", () => {
    expect(gatilhoRecorrente([{ type: "on_enter" }, todoSabado9h])).toEqual(todoSabado9h);
    expect(gatilhoRecorrente([{ type: "on_enter" }])).toBeNull();
    expect(gatilhoRecorrente("lixo")).toBeNull();

    expect(recorrenciaValida(todoSabado9h)).toBe(true);
    expect(recorrenciaValida({ type: "recurring", weekdays: [], time: "09:00" })).toBe(false);
    expect(recorrenciaValida({ type: "recurring", weekdays: ["saturday"], time: "" })).toBe(false);
    expect(recorrenciaValida({ type: "recurring", weekdays: ["sabado"], time: "09:00" })).toBe(false);
    expect(recorrenciaValida(null)).toBe(false);
  });
});

describe("estaNaHora", () => {
  /*
   * O monitor passa a cada 5 min; "é agora" é a janela (agora-5, agora]. O
   * horário cai em UMA passada — sem marcador de "já rodou hoje".
   */
  it("dispara na passada que contém o horário, e só nela", () => {
    expect(estaNaHora(todoSabado9h, sabado("09:00"))).toBe(true);
    expect(estaNaHora(todoSabado9h, sabado("09:04"))).toBe(true);
    expect(estaNaHora(todoSabado9h, sabado("09:05"))).toBe(false);
    expect(estaNaHora(todoSabado9h, sabado("08:59"))).toBe(false);
    expect(estaNaHora(todoSabado9h, sabado("14:00"))).toBe(false);
  });

  it("só nos dias marcados", () => {
    expect(estaNaHora(todoSabado9h, sexta("09:00"))).toBe(false);
    const segEsex = { type: "recurring" as const, weekdays: ["monday", "friday"], time: "09:00" };
    expect(estaNaHora(segEsex, sexta("09:02"))).toBe(true);
    expect(estaNaHora(segEsex, sabado("09:02"))).toBe(false);
  });

  /*
   * O container roda em UTC. Sábado 09:00 no Brasil é 12:00Z — e 23:00 de
   * sexta no Brasil já é sábado no relógio do processo. O dia é o do Brasil.
   */
  it("o dia e a hora são os do Brasil, não os do servidor", () => {
    const sexta23hBrasil = Date.parse("2026-09-19T02:00:00Z");
    const todaSextaAs23 = { type: "recurring" as const, weekdays: ["friday"], time: "23:00" };
    expect(estaNaHora(todaSextaAs23, sexta23hBrasil)).toBe(true);
    expect(estaNaHora({ ...todaSextaAs23, weekdays: ["saturday"] }, sexta23hBrasil)).toBe(false);
  });

  it("horário à meia-noite cai na passada que cruza o dia", () => {
    const todoSabado0h = { type: "recurring" as const, weekdays: ["saturday"], time: "00:00" };
    // Passada de sábado 00:03: janela (sex 23:58, sáb 00:03] — contém 00:00 de sábado.
    expect(estaNaHora(todoSabado0h, sabado("00:03"))).toBe(true);
    // Passada de sexta 23:58: janela (23:53, 23:58] — ainda não.
    expect(estaNaHora(todoSabado0h, sexta("23:58"))).toBe(false);

    const todaSexta2358 = { type: "recurring" as const, weekdays: ["friday"], time: "23:58" };
    // Passada de sábado 00:02 pega a sexta 23:58 pelo fim da véspera.
    expect(estaNaHora(todaSexta2358, sabado("00:02"))).toBe(true);
  });

  it("gatilho inválido nunca dispara", () => {
    expect(estaNaHora({ type: "recurring", weekdays: [], time: "09:00" }, sabado("09:00"))).toBe(false);
    expect(estaNaHora(null, sabado("09:00"))).toBe(false);
  });
});
