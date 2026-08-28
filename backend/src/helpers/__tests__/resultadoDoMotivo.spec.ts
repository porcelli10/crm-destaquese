import {
  RESULTADOS_DO_MOTIVO,
  RESULTADO_PADRAO,
  ehResultadoValido,
  normalizarResultado,
  taxaDeFechamento
} from "../resultadoDoMotivo";

describe("a lista de resultados", () => {
  it("tem exatamente ganho, perda e neutro", () => {
    expect([...RESULTADOS_DO_MOTIVO]).toEqual(["ganho", "perda", "neutro"]);
  });

  /*
   * O valor entra em SQL CRU no relatório (`origemCte`), então a lista fechada
   * é a proteção — a mesma régua dos status e das plataformas de origem. Um
   * valor novo aqui obriga a revisar quem o compara lá.
   */
  it("recusa o que não está na lista", () => {
    expect(ehResultadoValido("ganho")).toBe(true);
    expect(ehResultadoValido("venda")).toBe(false);
    expect(ehResultadoValido("")).toBe(false);
    expect(ehResultadoValido(null)).toBe(false);
    expect(ehResultadoValido("'; DROP TABLE")).toBe(false);
  });

  it("o padrão é neutro, e não ganho nem perda", () => {
    expect(RESULTADO_PADRAO).toBe("neutro");
  });
});

describe("normalizarResultado", () => {
  it("devolve o valor quando ele é conhecido", () => {
    expect(normalizarResultado("perda")).toBe("perda");
  });

  /*
   * Gravar lixo na coluna faria o atendimento sumir da conta sem aparecer em
   * lugar nenhum como excluído: ele não casaria com `ganho`, nem com `perda`,
   * nem com `neutro`, e o total das plataformas deixaria de bater com o número
   * de leads.
   */
  it("cai no padrão diante de valor desconhecido", () => {
    expect(normalizarResultado("vendido")).toBe("neutro");
    expect(normalizarResultado(undefined)).toBe("neutro");
    expect(normalizarResultado("GANHO")).toBe("neutro");
  });
});

describe("taxaDeFechamento", () => {
  it("é a fatia de ganhos sobre os classificados", () => {
    expect(taxaDeFechamento(31, 183)).toBe(16.9);
    expect(taxaDeFechamento(10, 48)).toBe(20.8);
  });

  it("guarda uma casa decimal", () => {
    // 16% e 16,9% mandam o lojista para lados diferentes quando a outra
    // plataforma está em 17%.
    expect(taxaDeFechamento(1, 3)).toBe(33.3);
  });

  /*
   * "Nenhum ganho em zero oportunidades" e "nenhum ganho em 200" são coisas
   * diferentes. O zero afirmaria um fracasso que não aconteceu — e é sobre
   * este número que alguém decide cortar verba de um anúncio.
   */
  it("é null sem classificado, nunca zero", () => {
    expect(taxaDeFechamento(0, 0)).toBeNull();
    expect(taxaDeFechamento(5, 0)).toBeNull();
  });

  it("distingue 'ninguém fechou' de 'ninguém classificou'", () => {
    expect(taxaDeFechamento(0, 40)).toBe(0);
    expect(taxaDeFechamento(0, 0)).toBeNull();
  });

  it("chega a 100 quando tudo classificado foi ganho", () => {
    expect(taxaDeFechamento(12, 12)).toBe(100);
  });
});
