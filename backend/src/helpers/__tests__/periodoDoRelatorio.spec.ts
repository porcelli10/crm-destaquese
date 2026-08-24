import {
  ATALHO_PADRAO,
  ATALHOS,
  diaCivil,
  resolverPeriodo
} from "../periodoDoRelatorio";

/*
 * 24/08/2026 às 02:30 UTC — que no Brasil ainda é a NOITE DE 23.
 *
 * Esta é a hora escolhida de propósito: é nela que o defeito de fuso aparece, e
 * ele não aparece em nenhuma outra. Rodando o teste às 10h da manhã, qualquer
 * implementação passa.
 */
const NOITE_DE_23 = Date.parse("2026-08-24T02:30:00Z");

describe("o dia civil é o do BRASIL, não o do servidor", () => {
  it("às 23:30 no Brasil ainda é o dia 23, embora em UTC já seja 24", () => {
    expect(diaCivil(NOITE_DE_23)).toBe("2026-08-23");
  });

  it('"hoje" à noite não pula para amanhã', () => {
    // O container roda em UTC. Se o atalho lesse o relógio dele, o período
    // viria 2026-08-24..2026-08-24 e o relatório voltaria ZERADO — sem erro
    // nenhum, e justamente nas horas mais movimentadas do dia.
    expect(resolverPeriodo({ periodo: "hoje" }, NOITE_DE_23)).toEqual({
      atalho: "hoje",
      dateFrom: "2026-08-23",
      dateTo: "2026-08-23"
    });
  });

  it("de manhã em UTC, o dia é o mesmo nos dois fusos", () => {
    expect(diaCivil(Date.parse("2026-08-24T13:00:00Z"))).toBe("2026-08-24");
  });
});

describe("os atalhos", () => {
  it('"ontem" é um dia só, o anterior', () => {
    expect(resolverPeriodo({ periodo: "ontem" }, NOITE_DE_23)).toEqual({
      atalho: "ontem",
      dateFrom: "2026-08-22",
      dateTo: "2026-08-22"
    });
  });

  it('"7d" inclui HOJE — são 7 dias civis, não 7 dias antes de hoje', () => {
    const p = resolverPeriodo({ periodo: "7d" }, NOITE_DE_23);
    expect(p.dateFrom).toBe("2026-08-17");
    expect(p.dateTo).toBe("2026-08-23");
  });

  it('"30d" cobre 30 dias contando o de hoje', () => {
    const p = resolverPeriodo({ periodo: "30d" }, NOITE_DE_23);
    expect(p.dateFrom).toBe("2026-07-25");
    expect(p.dateTo).toBe("2026-08-23");
  });

  it('"mes" é o mês CORRENTE, do dia 1 — não os últimos 30 dias', () => {
    const p = resolverPeriodo({ periodo: "mes" }, NOITE_DE_23);
    expect(p.dateFrom).toBe("2026-08-01");
    expect(p.dateTo).toBe("2026-08-23");
  });

  it('"mes-anterior" é o mês fechado inteiro', () => {
    const p = resolverPeriodo({ periodo: "mes-anterior" }, NOITE_DE_23);
    expect(p.dateFrom).toBe("2026-07-01");
    expect(p.dateTo).toBe("2026-07-31");
  });

  it('"mes-anterior" atravessa o ANO', () => {
    const p = resolverPeriodo(
      { periodo: "mes-anterior" },
      Date.parse("2026-01-15T15:00:00Z")
    );
    expect(p.dateFrom).toBe("2025-12-01");
    expect(p.dateTo).toBe("2025-12-31");
  });

  it('"mes-anterior" acerta fevereiro de ano bissexto', () => {
    const p = resolverPeriodo(
      { periodo: "mes-anterior" },
      Date.parse("2024-03-10T15:00:00Z")
    );
    expect(p.dateFrom).toBe("2024-02-01");
    expect(p.dateTo).toBe("2024-02-29");
  });

  it('"tudo" NÃO devolve data nenhuma — é ausência de corte', () => {
    const p = resolverPeriodo({ periodo: "tudo" }, NOITE_DE_23);
    expect(p.atalho).toBe("tudo");
    expect(p.dateFrom).toBeUndefined();
    expect(p.dateTo).toBeUndefined();
  });
});

describe("o padrão quando ninguém escolheu nada", () => {
  it("é 30 dias, e NUNCA a base inteira", () => {
    const p = resolverPeriodo({}, NOITE_DE_23);
    expect(p.atalho).toBe(ATALHO_PADRAO);
    // O ponto do teste: `dateFrom` existe. Sem período o `buildWhere` não
    // filtra data, e quem perguntou "como foi hoje?" receberia o número da
    // base desde fevereiro — um valor real que não é do dia.
    expect(p.dateFrom).toBe("2026-07-25");
    expect(p.dateTo).toBe("2026-08-23");
  });

  it("string vazia também cai no padrão", () => {
    expect(resolverPeriodo({ periodo: "" }, NOITE_DE_23).atalho).toBe(
      ATALHO_PADRAO
    );
  });
});

describe("data explícita", () => {
  it("vence o atalho", () => {
    const p = resolverPeriodo(
      { periodo: "hoje", dateFrom: "2026-08-01", dateTo: "2026-08-19" },
      NOITE_DE_23
    );
    expect(p).toEqual({
      atalho: null,
      dateFrom: "2026-08-01",
      dateTo: "2026-08-19"
    });
  });

  it("uma ponta só é aceita — 'de 01/08 até hoje' é pergunta legítima", () => {
    const p = resolverPeriodo({ dateFrom: "2026-08-01" }, NOITE_DE_23);
    expect(p.dateFrom).toBe("2026-08-01");
    expect(p.dateTo).toBeUndefined();
  });
});

describe("o que é recusado, e por que não é ignorado", () => {
  it("atalho desconhecido é ERRO, com a lista de opções dentro", () => {
    // Cair num padrão calado faria o agente afirmar o número de um mês
    // acreditando que é o da semana.
    expect(() => resolverPeriodo({ periodo: "semana" })).toThrow(/semana/);
    ATALHOS.forEach(a => {
      expect(() => resolverPeriodo({ periodo: "semana" })).toThrow(
        new RegExp(a)
      );
    });
  });

  it("data no formato errado é ERRO, não período padrão", () => {
    // `2026/08/01` é o erro de digitação mais comum, e o `buildWhere` o
    // descarta em silêncio: o chamador receberia 30 dias achando que filtrou.
    expect(() => resolverPeriodo({ dateFrom: "2026/08/01" })).toThrow(
      /dateFrom/
    );
    expect(() => resolverPeriodo({ dateTo: "01-08-2026" })).toThrow(/dateTo/);
  });

  it("data com hora não passa — o corte é por dia civil", () => {
    expect(() =>
      resolverPeriodo({ dateFrom: "2026-08-01T00:00:00Z" })
    ).toThrow(/dateFrom/);
  });
});
