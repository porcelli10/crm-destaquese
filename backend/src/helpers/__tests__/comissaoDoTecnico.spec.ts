import {
  baseValida,
  regraDoTecnico,
  semanaDe,
  valorDaBase,
  valorDaComissao
} from "../comissaoDoTecnico";

describe("comissão do técnico — regra", () => {
  it("o % do técnico vence o da empresa, e 0 é um percentual", () => {
    expect(regraDoTecnico({ technicianCommissionRate: "10" }, { rate: 5 })).toEqual({
      rate: 10,
      base: "servico"
    });
    expect(regraDoTecnico({ technicianCommissionRate: 0 }, { rate: 5 })?.rate).toBe(0);
    expect(regraDoTecnico({ technicianCommissionRate: null }, { rate: "7,5" })?.rate).toBe(7.5);
  });

  it("sem % em lugar nenhum não inventa comissão", () => {
    expect(regraDoTecnico(null, { rate: null })).toBeNull();
    expect(regraDoTecnico({ technicianCommissionRate: "abc" }, {})).toBeNull();
  });

  it("a base cai do técnico para a empresa e por fim na mão de obra", () => {
    expect(
      regraDoTecnico({ technicianCommissionRate: 10, technicianCommissionBase: "total" }, { base: "servico" })
        ?.base
    ).toBe("total");
    expect(regraDoTecnico({ technicianCommissionRate: 10 }, { base: "total" })?.base).toBe("total");
    expect(regraDoTecnico({ technicianCommissionRate: 10 }, { base: "xyz" })?.base).toBe("servico");
    expect(baseValida(" TOTAL ")).toBe("total");
    expect(baseValida("peca")).toBeNull();
  });
});

describe("comissão do técnico — valores", () => {
  const os = {
    totalValue: 450,
    discount: 50,
    items: [
      { type: "servico", quantity: 1, unitPrice: 200 },
      { type: "peca", quantity: 2, unitPrice: 150 }
    ]
  };

  it("mão de obra = serviços menos a parte do desconto que cabe a eles", () => {
    // desconto 50 × (200 / 500) = 20 → 200 − 20 = 180
    expect(valorDaBase(os, "servico")).toBe(180);
  });

  it("total = o total da O.S.", () => {
    expect(valorDaBase(os, "total")).toBe(450);
  });

  it("item sem tipo conta como serviço (o padrão da coluna)", () => {
    expect(valorDaBase({ items: [{ quantity: 1, unitPrice: 80 }] }, "servico")).toBe(80);
  });

  it("arredonda em centavos", () => {
    expect(valorDaComissao(180, 7.5)).toBe(13.5);
    expect(valorDaComissao(99.99, 3.33)).toBe(3.33);
  });
});

describe("semana", () => {
  it("vai de segunda a domingo", () => {
    expect(semanaDe("2026-11-25")).toEqual({ de: "2026-11-23", ate: "2026-11-29" }); // quarta
    expect(semanaDe("2026-11-23")).toEqual({ de: "2026-11-23", ate: "2026-11-29" }); // segunda
    expect(semanaDe("2026-11-29")).toEqual({ de: "2026-11-23", ate: "2026-11-29" }); // domingo
  });
});
