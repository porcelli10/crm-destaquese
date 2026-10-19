import {
  atrasoDoContato,
  deslocamentoDoContato,
  ESPACAMENTO_MINIMO_MS,
  inicioDaCampanha
} from "../ritmoDaCampanha";

const padrao = { messageInterval: 20, longerIntervalAfter: 20, greaterInterval: 60 };

describe("ritmo da campanha", () => {
  it("cada contato sai um intervalo depois do anterior (o defeito de 16/10)", () => {
    const sem = { messageInterval: 5, longerIntervalAfter: 0, greaterInterval: 0 };
    expect(deslocamentoDoContato(0, sem)).toBe(0);
    expect(deslocamentoDoContato(1, sem)).toBe(5000);
    expect(deslocamentoDoContato(10, sem)).toBe(50000);
  });

  it("o intervalo é em SEGUNDOS, não em milissegundos", () => {
    expect(deslocamentoDoContato(1, padrao)).toBe(20000);
  });

  it("a cada N mensagens entra a pausa maior", () => {
    expect(deslocamentoDoContato(19, padrao)).toBe(19 * 20000);
    expect(deslocamentoDoContato(20, padrao)).toBe(20 * 20000 + 60000);
    expect(deslocamentoDoContato(40, padrao)).toBe(40 * 20000 + 120000);
  });

  it("'sem intervalo' ainda espaça pelo mínimo", () => {
    const zero = { messageInterval: 0, longerIntervalAfter: 0, greaterInterval: 0 };
    expect(deslocamentoDoContato(4, zero)).toBe(4 * ESPACAMENTO_MINIMO_MS);
  });

  it("lixo nas configurações não vira NaN", () => {
    const lixo: any = { messageInterval: "x", longerIntervalAfter: undefined, greaterInterval: -5 };
    expect(deslocamentoDoContato(3, lixo)).toBe(3 * ESPACAMENTO_MINIMO_MS);
  });

  it("10.780 contatos não saem todos no mesmo instante", () => {
    const atrasos = new Set(
      Array.from({ length: 10780 }, (_, i) => deslocamentoDoContato(i, padrao))
    );
    expect(atrasos.size).toBe(10780);
  });

  it("agendada no passado começa agora; no futuro, na hora marcada", () => {
    const agora = Date.parse("2026-10-16T17:30:00Z");
    expect(inicioDaCampanha("2026-10-16T17:21:00Z", agora)).toBe(agora);
    expect(inicioDaCampanha("2026-10-16T17:31:00Z", agora)).toBe(agora + 60000);
    expect(inicioDaCampanha(null, agora)).toBe(agora);
  });

  it("o atraso nunca é negativo", () => {
    const agora = 1000000;
    expect(atrasoDoContato(0, agora - 50000, agora, padrao)).toBe(0);
    expect(atrasoDoContato(2, agora, agora, padrao)).toBe(40000);
  });
});
