import {
  ALERTA_MS,
  condicaoDeJanela,
  ehFiltroDeJanela
} from "../filtroDeJanela";

describe("filtroDeJanela", () => {
  it("só aceita os três estados", () => {
    expect(ehFiltroDeJanela("aberta")).toBe(true);
    expect(ehFiltroDeJanela("acabando")).toBe(true);
    expect(ehFiltroDeJanela("fechada")).toBe(true);
    expect(ehFiltroDeJanela("todas")).toBe(false);
    expect(ehFiltroDeJanela("'; DROP TABLE")).toBe(false);
    expect(ehFiltroDeJanela(undefined)).toBe(false);
  });

  it("valor desconhecido ou empresa inválida não gera condição", () => {
    expect(condicaoDeJanela("x", 1)).toBeNull();
    expect(condicaoDeJanela(undefined, 1)).toBeNull();
    expect(condicaoDeJanela("aberta", "abc")).toBeNull();
  });

  it("limiar de alerta é de 6h", () => {
    expect(ALERTA_MS).toBe(6 * 3600 * 1000);
  });

  it("aberta = mais de 6h de sobra (entrada nas últimas 18h)", () => {
    const sql = condicaoDeJanela("aberta", 71)!;
    expect(sql).toContain("> NOW() - INTERVAL '64800 seconds'");
    expect(sql).not.toContain("86400");
  });

  it("acabando = entre 18h e 24h atrás", () => {
    const sql = condicaoDeJanela("acabando", 71)!;
    expect(sql).toContain("> NOW() - INTERVAL '86400 seconds'");
    expect(sql).toContain("<= NOW() - INTERVAL '64800 seconds'");
  });

  it("fechada inclui quem nunca escreveu", () => {
    const sql = condicaoDeJanela("fechada", 71)!;
    expect(sql).toContain("IS NULL");
    expect(sql).toContain("<= NOW() - INTERVAL '86400 seconds'");
  });

  it("restringe ao canal oficial e à empresa, nas duas consultas", () => {
    for (const f of ["aberta", "acabando", "fechada"]) {
      const sql = condicaoDeJanela(f, 71)!;
      expect(sql).toContain(`w."channel" = 'official'`);
      expect(sql).toContain(`w."companyId" = 71`);
      expect(sql).toContain(`m."companyId" = 71`);
      expect(sql).toContain(`m."fromMe" = false`);
    }
  });

  it("não deixa :nome para o Sequelize confundir com replacement", () => {
    for (const f of ["aberta", "acabando", "fechada"]) {
      expect(condicaoDeJanela(f, 71)!).not.toMatch(/:\w/);
    }
  });
});
