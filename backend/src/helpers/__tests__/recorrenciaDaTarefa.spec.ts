/*
 * A repetição da tarefa. Os instantes estão em UTC de propósito: 17:00 no
 * Brasil é 20:00Z, e 21:00 de sexta no Brasil já é sábado em UTC — é nessa
 * hora que um cálculo pelo fuso do processo erraria o dia.
 */
import {
  descreverRecorrencia,
  lerRecorrencia,
  mesmaRecorrencia,
  ocorrenciaAposConcluir,
  ocorrenciaVigente,
  primeiraOcorrencia,
  proximaOcorrencia,
  Recorrencia
} from "../recorrenciaDaTarefa";
import { normalizarTarefa } from "../tarefa";

const TODO_DIA: Recorrencia = { tipo: "semanal", dias: [0, 1, 2, 3, 4, 5, 6] };
const DIAS_UTEIS: Recorrencia = { tipo: "semanal", dias: [1, 2, 3, 4, 5] };

// 2026-10-30 é sexta-feira.
const SEXTA_17H = new Date("2026-10-30T20:00:00Z");

describe("lerRecorrencia", () => {
  it("nulo e vazio são tarefa única", () => {
    expect(lerRecorrencia(null, SEXTA_17H)).toBeNull();
    expect(lerRecorrencia("", SEXTA_17H)).toBeNull();
    expect(lerRecorrencia(undefined, SEXTA_17H)).toBeNull();
  });

  it("aceita JSON em texto e ordena/deduplica os dias", () => {
    expect(lerRecorrencia('{"tipo":"semanal","dias":[5,1,1]}', null)).toEqual({
      tipo: "semanal",
      dias: [1, 5]
    });
  });

  it("recusa dia fora de 0–6, lista vazia e tipo desconhecido", () => {
    expect(lerRecorrencia({ tipo: "semanal", dias: [7] }, null)).toBe("invalida");
    expect(lerRecorrencia({ tipo: "semanal", dias: [] }, null)).toBe("invalida");
    expect(lerRecorrencia({ tipo: "anual" }, null)).toBe("invalida");
    expect(lerRecorrencia("todo dia", null)).toBe("invalida");
  });

  it("mensal sem dia usa o dia do prazo no Brasil", () => {
    // 01/11 às 01:00Z ainda é 31/10 no Brasil.
    expect(
      lerRecorrencia({ tipo: "mensal" }, new Date("2026-11-01T01:00:00Z"))
    ).toEqual({ tipo: "mensal", dia: 31 });
  });
});

describe("proximaOcorrencia", () => {
  it("todo dia: amanhã na mesma hora", () => {
    expect(proximaOcorrencia(TODO_DIA, SEXTA_17H, SEXTA_17H)?.toISOString()).toBe(
      "2026-10-31T20:00:00.000Z"
    );
  });

  it("dias úteis: da sexta pula para a segunda", () => {
    expect(
      proximaOcorrencia(DIAS_UTEIS, SEXTA_17H, SEXTA_17H)?.toISOString()
    ).toBe("2026-11-02T20:00:00.000Z");
  });

  it("dias úteis às 21h de sexta (sábado em UTC) continua sendo sexta", () => {
    const sexta21h = new Date("2026-10-31T00:00:00Z");
    const antes = new Date("2026-10-30T23:00:00Z");
    expect(proximaOcorrencia(DIAS_UTEIS, sexta21h, antes)?.toISOString()).toBe(
      "2026-10-31T00:00:00.000Z"
    );
  });

  it("mensal no dia 31 cai no último dia do mês curto", () => {
    const rec: Recorrencia = { tipo: "mensal", dia: 31 };
    const jan31 = new Date("2027-01-31T12:00:00Z");
    expect(proximaOcorrencia(rec, jan31, jan31)?.toISOString()).toBe(
      "2027-02-28T12:00:00.000Z"
    );
  });
});

describe("primeiraOcorrencia", () => {
  it("prazo no futuro que casa com a regra fica como está", () => {
    const agora = new Date("2026-10-30T15:00:00Z");
    expect(primeiraOcorrencia(TODO_DIA, SEXTA_17H, agora)).toEqual(SEXTA_17H);
  });

  it("criada às 17:05 com 'hoje 17:00' começa amanhã", () => {
    const agora = new Date("2026-10-30T20:05:00Z");
    expect(primeiraOcorrencia(TODO_DIA, SEXTA_17H, agora).toISOString()).toBe(
      "2026-10-31T20:00:00.000Z"
    );
  });

  it("dias úteis marcado para um sábado vai para a segunda", () => {
    const sabado = new Date("2026-10-31T20:00:00Z");
    const agora = new Date("2026-10-30T15:00:00Z");
    expect(primeiraOcorrencia(DIAS_UTEIS, sabado, agora).toISOString()).toBe(
      "2026-11-02T20:00:00.000Z"
    );
  });
});

describe("ocorrenciaAposConcluir", () => {
  it("concluir às 10h o lembrete das 17h de hoje: próximo é amanhã", () => {
    const agora = new Date("2026-10-30T13:00:00Z");
    expect(ocorrenciaAposConcluir(TODO_DIA, SEXTA_17H, agora)?.toISOString()).toBe(
      "2026-10-31T20:00:00.000Z"
    );
  });

  it("concluir um atrasado de dias: o próximo é depois de agora", () => {
    const agora = new Date("2026-11-03T22:00:00Z");
    expect(ocorrenciaAposConcluir(TODO_DIA, SEXTA_17H, agora)?.toISOString()).toBe(
      "2026-11-04T20:00:00.000Z"
    );
  });
});

describe("ocorrenciaVigente", () => {
  it("antes do aviso de amanhã, não anda", () => {
    const agora = new Date("2026-10-31T19:59:00Z");
    expect(ocorrenciaVigente(TODO_DIA, SEXTA_17H, 0, agora)).toBeNull();
  });

  it("chegou o aviso de amanhã: anda para amanhã", () => {
    const agora = new Date("2026-10-31T20:00:00Z");
    expect(ocorrenciaVigente(TODO_DIA, SEXTA_17H, 0, agora)?.toISOString()).toBe(
      "2026-10-31T20:00:00.000Z"
    );
  });

  it("respeita o lembrete antecipado", () => {
    const agora = new Date("2026-10-31T19:45:00Z");
    expect(ocorrenciaVigente(TODO_DIA, SEXTA_17H, 15, agora)?.toISOString()).toBe(
      "2026-10-31T20:00:00.000Z"
    );
  });

  it("servidor fora por dias: pula para a ocorrência mais recente, um aviso só", () => {
    const agora = new Date("2026-11-04T21:00:00Z");
    expect(ocorrenciaVigente(TODO_DIA, SEXTA_17H, 0, agora)?.toISOString()).toBe(
      "2026-11-04T20:00:00.000Z"
    );
  });
});

describe("mesmaRecorrencia", () => {
  it("compara por valor, não pela ordem das chaves que o JSONB devolve", () => {
    const doBanco = JSON.parse('{"dias":[1,2,3,4,5],"tipo":"semanal"}');
    expect(mesmaRecorrencia(DIAS_UTEIS, doBanco)).toBe(true);
    expect(mesmaRecorrencia(DIAS_UTEIS, TODO_DIA)).toBe(false);
    expect(mesmaRecorrencia(null, undefined)).toBe(true);
  });
});

describe("descreverRecorrencia", () => {
  it("escreve as formas comuns", () => {
    expect(descreverRecorrencia(TODO_DIA)).toBe("todo dia");
    expect(descreverRecorrencia(DIAS_UTEIS)).toBe("seg a sex");
    expect(descreverRecorrencia({ tipo: "semanal", dias: [1, 3, 5] })).toBe(
      "seg, qua e sex"
    );
    expect(descreverRecorrencia({ tipo: "mensal", dia: 5 })).toBe(
      "todo dia 5 do mês"
    );
  });
});

describe("normalizarTarefa com repetição", () => {
  it("repetir sem dia e hora é recusado", () => {
    const r = normalizarTarefa({ title: "x", recurrence: TODO_DIA });
    expect(r.ok).toBe(false);
  });

  it("repetição ilegível é erro, não tarefa única", () => {
    const r = normalizarTarefa({
      title: "x",
      dueAt: SEXTA_17H.toISOString(),
      recurrence: { tipo: "qualquer" }
    });
    expect(r.ok).toBe(false);
  });

  it("devolve a regra normalizada", () => {
    const r = normalizarTarefa({
      title: "Responder o Suporte",
      dueAt: SEXTA_17H.toISOString(),
      recurrence: { tipo: "semanal", dias: [5, 1, 2, 3, 4] }
    });
    expect(r.ok && r.tarefa.recurrence).toEqual(DIAS_UTEIS);
  });
});
