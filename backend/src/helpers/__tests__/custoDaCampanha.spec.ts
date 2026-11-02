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
  it("usa a tarifa CONFIGURADA como primária e calcula o custo", () => {
    const e = montarEstimativa({
      contatos: 1000,
      categoria: "marketing",
      tarifaConfigurada: 0.0625,
      tarifaReal: null
    });
    expect(e.fonte).toBe("configurada");
    expect(e.tarifa).toBe(0.0625);
    expect(e.custo).toBeCloseTo(62.5, 4);
    expect(e.divergiu).toBe(false);
  });

  it("cai na tarifa da Meta quando não há configurada", () => {
    const e = montarEstimativa({
      contatos: 200,
      categoria: "marketing",
      tarifaConfigurada: null,
      tarifaReal: 0.07
    });
    expect(e.fonte).toBe("meta");
    expect(e.tarifa).toBe(0.07);
    expect(e.custo).toBeCloseTo(14, 4);
  });

  it("sem nenhuma tarifa: custo null, fonte indisponível — nunca zero", () => {
    const e = montarEstimativa({
      contatos: 500,
      categoria: "marketing",
      tarifaConfigurada: null,
      tarifaReal: null
    });
    expect(e.fonte).toBe("indisponivel");
    expect(e.tarifa).toBeNull();
    expect(e.custo).toBeNull();
  });

  it("marca divergência quando a Meta cobrou acima da tolerância", () => {
    // 0,068 contra 0,0625 configurado = ~8,8% > 5%.
    const e = montarEstimativa({
      contatos: 100,
      categoria: "marketing",
      tarifaConfigurada: 0.0625,
      tarifaReal: 0.068
    });
    expect(e.divergiu).toBe(true);
    // O custo mostrado continua sendo o da configurada.
    expect(e.tarifa).toBe(0.0625);
    expect(e.tarifaReal).toBe(0.068);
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
