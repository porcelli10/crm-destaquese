import {
  calcularFechamento,
  ehCartao,
  lerEntradaDoFechamento,
  percentual,
  reais
} from "../fechamentoDeCaixa";

describe("fechamento do caixa — a conta", () => {
  it("entradas − imposto (sobre tudo) − taxa (só sobre o cartão) − despesas", () => {
    const r = calcularFechamento({
      entradas: 1000,
      cartao: 400,
      impostoPct: 6,
      taxaCartaoPct: 3.5,
      despesas: 150
    });
    expect(r.imposto).toBe(60);
    expect(r.taxaCartao).toBe(14);
    expect(r.sobrou).toBe(776);
  });

  it("arredonda em centavos", () => {
    const r = calcularFechamento({ entradas: 99.99, cartao: 33.33, impostoPct: 6.5, taxaCartaoPct: 2.99, despesas: 0 });
    expect(r.imposto).toBe(6.5);
    expect(r.taxaCartao).toBe(1);
    expect(r.sobrou).toBe(92.49);
  });

  it("dia de despesa grande dá sobra NEGATIVA, e não zero", () => {
    expect(calcularFechamento({ entradas: 100, cartao: 0, impostoPct: 0, taxaCartaoPct: 0, despesas: 300 }).sobrou).toBe(-200);
  });

  it("o cartão nunca passa das entradas na conta", () => {
    const r = calcularFechamento({ entradas: 100, cartao: 500, impostoPct: 0, taxaCartaoPct: 10, despesas: 0 });
    expect(r.cartao).toBe(100);
    expect(r.taxaCartao).toBe(10);
  });
});

describe("fechamento do caixa — o que é cartão", () => {
  it.each([
    ["Cartão de crédito", true],
    ["Cartão crédito", true],
    ["CARTAO DEBITO", true],
    ["débito", true],
    ["Maquininha", true],
    ["PIX", false],
    ["Dinheiro", false],
    ["Espécie", false],
    ["", false],
    [null, false]
  ])("%s → %s", (forma, esperado) => {
    expect(ehCartao(forma as any)).toBe(esperado);
  });
});

describe("fechamento do caixa — leitura da tela", () => {
  it("aceita vírgula", () => {
    expect(percentual("3,5")).toBe(3.5);
    expect(reais("10,25")).toBe(10.25);
  });

  it("percentual fora de 0–100 e valor negativo são recusados", () => {
    expect(percentual("101")).toBeNull();
    expect(percentual("-1")).toBeNull();
    expect(reais("-5")).toBeNull();
    expect(reais("abc")).toBeNull();
  });

  it("devolve TODOS os erros de uma vez", () => {
    const { entrada, erros } = lerEntradaDoFechamento({ entradas: "", impostoPct: 200, taxaCartaoPct: -1 });
    expect(entrada).toBeUndefined();
    expect(erros).toHaveLength(3);
  });

  it("cartão maior que as entradas é recusado", () => {
    const { erros } = lerEntradaDoFechamento({ entradas: 100, cartao: 150 });
    expect(erros).toContain("O recebido em cartão não pode ser maior que o total que entrou.");
  });

  it("sem cartão, despesas e percentuais, vale zero", () => {
    const { entrada } = lerEntradaDoFechamento({ entradas: "500" });
    expect(entrada).toEqual({ entradas: 500, cartao: 0, despesas: 0, impostoPct: 0, taxaCartaoPct: 0 });
  });
});
