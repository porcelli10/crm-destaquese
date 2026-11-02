/*
 * O custo estimado do disparo na Meta. O que se protege aqui é um número que
 * vai na frente de quem aperta "disparar" — se ele mente, a pessoa decide
 * gastar errado. Então: tarifa configurada é a primária, a cobrada só confere,
 * e nada vira custo inventado quando falta dado.
 */
import {
  chaveDaCategoria,
  rotuloDaCategoria,
  tarifaDoPricingAnalytics,
  montarEstimativa
} from "../custoDaCampanha";

describe("chaveDaCategoria", () => {
  it("mapeia as três categorias da Meta, em maiúsculo", () => {
    expect(chaveDaCategoria("MARKETING")).toBe("marketing");
    expect(chaveDaCategoria("UTILITY")).toBe("utility");
    expect(chaveDaCategoria("AUTHENTICATION")).toBe("authentication");
  });

  it("aceita minúsculo e espaços", () => {
    expect(chaveDaCategoria("  marketing ")).toBe("marketing");
  });

  it("devolve null para o que não é categoria de template", () => {
    // "serviço" não é template — é resposta livre na janela de 24h.
    expect(chaveDaCategoria("SERVICE")).toBeNull();
    expect(chaveDaCategoria("")).toBeNull();
    expect(chaveDaCategoria(null)).toBeNull();
    expect(chaveDaCategoria(undefined)).toBeNull();
  });
});

describe("rotuloDaCategoria", () => {
  it("escreve em português", () => {
    expect(rotuloDaCategoria("marketing")).toBe("Marketing");
    expect(rotuloDaCategoria("utility")).toBe("Utilidade");
    expect(rotuloDaCategoria("authentication")).toBe("Autenticação");
  });
});

describe("tarifaDoPricingAnalytics", () => {
  it("soma custo e volume da categoria e divide", () => {
    const resposta = {
      data: [
        {
          data_points: [
            { pricing_category: "MARKETING", cost: 10, volume: 100, currency: "BRL" },
            { pricing_category: "MARKETING", cost: 5, volume: 100 },
            { pricing_category: "UTILITY", cost: 1, volume: 100 }
          ]
        }
      ]
    };
    const r = tarifaDoPricingAnalytics(resposta, "marketing");
    // (10+5)/(100+100) = 0,075
    expect(r.tarifa).toBeCloseTo(0.075, 6);
    expect(r.moeda).toBe("BRL");
  });

  it("isola a categoria pedida", () => {
    const resposta = {
      data: [
        { pricing_category: "MARKETING", cost: 20, volume: 100 },
        { pricing_category: "UTILITY", cost: 4, volume: 100 }
      ]
    };
    expect(tarifaDoPricingAnalytics(resposta, "utility").tarifa).toBeCloseTo(
      0.04,
      6
    );
  });

  it("devolve null quando a categoria não aparece", () => {
    const resposta = { data: [{ pricing_category: "UTILITY", cost: 4, volume: 100 }] };
    expect(tarifaDoPricingAnalytics(resposta, "marketing").tarifa).toBeNull();
  });

  it("devolve null quando o volume é zero (não divide por zero)", () => {
    const resposta = { data: [{ pricing_category: "MARKETING", cost: 0, volume: 0 }] };
    expect(tarifaDoPricingAnalytics(resposta, "marketing").tarifa).toBeNull();
  });

  it("não quebra com resposta vazia, nula ou de forma estranha", () => {
    expect(tarifaDoPricingAnalytics(null, "marketing").tarifa).toBeNull();
    expect(tarifaDoPricingAnalytics({}, "marketing").tarifa).toBeNull();
    expect(tarifaDoPricingAnalytics({ data: [] }, "marketing").tarifa).toBeNull();
    expect(
      tarifaDoPricingAnalytics({ data: [{ foo: "bar" }] }, "marketing").tarifa
    ).toBeNull();
  });

  it("aceita os pontos no topo, sem o nó data_points", () => {
    const resposta = {
      data: [{ pricing_category: "MARKETING", cost: 6, volume: 100 }]
    };
    expect(tarifaDoPricingAnalytics(resposta, "marketing").tarifa).toBeCloseTo(
      0.06,
      6
    );
  });
});

describe("montarEstimativa", () => {
  it("a tarifa da META é a PRIMÁRIA (automática), e vence a configurada", () => {
    const e = montarEstimativa({
      contatos: 1000,
      categoria: "marketing",
      tarifaConfigurada: 0.0625,
      tarifaReal: 0.07
    });
    expect(e.fonte).toBe("meta");
    expect(e.tarifa).toBe(0.07);
    expect(e.custo).toBeCloseTo(70, 4);
  });

  it("usa a configurada quando não há tarifa real da Meta (override)", () => {
    const e = montarEstimativa({
      contatos: 1000,
      categoria: "marketing",
      tarifaConfigurada: 0.05,
      tarifaReal: null
    });
    expect(e.fonte).toBe("configurada");
    expect(e.tarifa).toBe(0.05);
    expect(e.custo).toBeCloseTo(50, 4);
  });

  it("sem real e sem configurada, usa a REFERÊNCIA do Brasil — nunca null", () => {
    const e = montarEstimativa({
      contatos: 500,
      categoria: "marketing",
      tarifaConfigurada: null,
      tarifaReal: null
    });
    expect(e.fonte).toBe("referencia");
    expect(e.tarifa).toBe(0.0625);
    expect(e.custo).toBeCloseTo(31.25, 4);
  });

  it("a referência respeita a categoria (utilidade é mais barata)", () => {
    const e = montarEstimativa({
      contatos: 1000,
      categoria: "utility",
      tarifaConfigurada: null,
      tarifaReal: null
    });
    expect(e.fonte).toBe("referencia");
    expect(e.tarifa).toBe(0.0068);
    expect(e.custo).toBeCloseTo(6.8, 4);
  });

  it("marca divergência, mas o custo usa o valor da META (que é o primário)", () => {
    // 0,068 cobrado contra 0,0625 configurado = ~8,8% > 5%.
    const e = montarEstimativa({
      contatos: 100,
      categoria: "marketing",
      tarifaConfigurada: 0.0625,
      tarifaReal: 0.068
    });
    expect(e.divergiu).toBe(true);
    expect(e.fonte).toBe("meta");
    expect(e.tarifa).toBe(0.068);
  });

  it("não marca divergência dentro da tolerância", () => {
    const e = montarEstimativa({
      contatos: 100,
      categoria: "marketing",
      tarifaConfigurada: 0.0625,
      tarifaReal: 0.064
    });
    expect(e.divergiu).toBe(false);
  });

  it("não divide por zero ao medir divergência com tarifa configurada 0", () => {
    const e = montarEstimativa({
      contatos: 100,
      categoria: "marketing",
      tarifaConfigurada: 0,
      tarifaReal: 0.05
    });
    expect(e.divergiu).toBe(false);
  });
});
