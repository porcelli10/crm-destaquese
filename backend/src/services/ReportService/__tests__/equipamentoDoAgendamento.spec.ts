import {
  equipamentoCte,
  equipamentoPorTicketSql,
  equipamentoSelect,
  resumirEquipamentos,
  produtoCanonico,
  marcaCanonica
} from "../equipamentoDoAgendamento";

describe("equipamentoDoAgendamento", () => {
  const cte = equipamentoCte(9);

  it("lê os campos do card só da empresa pedida", () => {
    expect(cte).toContain(`"companyId" = 9`);
    expect(equipamentoCte(NaN as any)).toContain(`"companyId" = 0`);
  });

  it("conta só quem agendou, uma linha por atendimento", () => {
    expect(cte).toContain(`WHERE a."agendou"`);
    expect(cte).toContain("GROUP BY 1");
  });

  it("aceita os mesmos nomes da O.S. automática, na ordem de preferência", () => {
    const tipo = cte.indexOf("'tipo de equipamento'");
    const equipamento = cte.indexOf("'equipamento'");
    expect(tipo).toBeGreaterThan(-1);
    expect(equipamento).toBeGreaterThan(tipo);
    expect(cte).toContain("'marca'");
    expect(cte).toContain("'aparelho/modelo'");
  });

  it("a string que chega ao driver não tem :nome nem regex comido pelo JS", () => {
    const tudo = cte + equipamentoSelect() + equipamentoPorTicketSql([1, 2]);
    expect(tudo).toContain("'\\s+'");
    expect(tudo).not.toContain("[[:");
    // `::json` é cast; qualquer outro `:palavra` viraria replacement.
    expect(tudo.replace(/::/g, "")).not.toMatch(/:[a-zA-Z_]/);
  });

  it("agrupa sem diferenciar maiúscula nem acento e deixa de fora quem não tem nenhum dos dois", () => {
    const sql = equipamentoSelect();
    expect(sql).toContain("GROUP BY translate(lower(e.produto)");
    expect(sql).toContain("translate(lower(e.marca)");
    expect(sql).toContain("e.produto IS NOT NULL OR e.marca IS NOT NULL");
  });

  it("por linha: só inteiros entram no IN, e lista vazia não quebra o SQL", () => {
    expect(equipamentoPorTicketSql([3, "4; DROP" as any, 5])).toContain("IN (3,5)");
    expect(equipamentoPorTicketSql([])).toContain("IN (0)");
  });

  it("resume as linhas, com nulo onde o campo não existe", () => {
    expect(
      resumirEquipamentos([
        { produto: "celular", marca: null, total: "3" },
        { produto: null, marca: "JBL", total: 1 }
      ])
    ).toEqual([
      { product: "celular", brand: null, total: 3 },
      { product: null, brand: "JBL", total: 1 }
    ]);
    expect(resumirEquipamentos(null)).toEqual([]);
  });

  it("soma geladeira e refrigerador na mesma linha, por marca, e reordena", () => {
    expect(
      resumirEquipamentos([
        { produto: "celular", marca: "Samsung", total: 5 },
        { produto: "geladeira", marca: "Electrolux", total: 4 },
        { produto: "Refrigerador", marca: "Electrolux", total: 3 },
        { produto: "refrigerador", marca: "LG", total: 2 }
      ])
    ).toEqual([
      { product: "geladeira", brand: "Electrolux", total: 7 },
      { product: "celular", brand: "Samsung", total: 5 },
      { product: "geladeira", brand: "LG", total: 2 }
    ]);
  });

  it("soma micro-ondas com microondas e Electrolux com Eletrolux", () => {
    expect(
      resumirEquipamentos([
        { produto: "micro-ondas", marca: "Electrolux", total: 3 },
        { produto: "Microondas", marca: "eletrolux", total: 2 },
        { produto: "forno micro-ondas", marca: "Electrolux", total: 1 }
      ])
    ).toEqual([
      { product: "micro-ondas", brand: "Electrolux", total: 5 },
      { product: "forno micro-ondas", brand: "Electrolux", total: 1 }
    ]);
    expect(marcaCanonica("ELETROLUX")).toBe("Electrolux");
    expect(marcaCanonica("Elettromec")).toBe("Elettromec");
  });

  it("não junta por semelhança: só o que está na lista de sinônimos", () => {
    expect(produtoCanonico("REFRIGERADOR ")).toBe("geladeira");
    expect(produtoCanonico("refrigerador comercial")).toBe("refrigerador comercial");
    expect(produtoCanonico(null)).toBeNull();
  });
});
