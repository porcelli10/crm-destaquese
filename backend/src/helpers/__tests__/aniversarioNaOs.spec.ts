import { condicaoDeAniversarioSql, normalizarDataDeNascimento } from "../aniversario";

// 2026-11-06 12:00 no Brasil.
const HOJE = new Date("2026-11-06T15:00:00Z");

describe("normalizarDataDeNascimento", () => {
  it.each([
    ["1990-03-07", "1990-03-07"],
    ["7/3/1990", "1990-03-07"],
    ["29/02/2000", "2000-02-29"],
    ["29/02/2001", null],
    ["31/04/1990", null],
    ["01/01/1899", null],
    ["07/11/2026", null], // amanhã: futuro
    ["06/11/2026", "2026-11-06"],
    ["abc", null],
    ["", null],
    [null, null]
  ])("%p → %p", (entrada, esperado) => {
    expect(normalizarDataDeNascimento(entrada, HOJE)).toBe(esperado);
  });

  it("às 22h no Brasil (01h UTC do dia seguinte) o 'hoje' ainda é o do Brasil", () => {
    const noite = new Date("2026-11-07T01:00:00Z"); // 06/11 22h em Brasília
    expect(normalizarDataDeNascimento("07/11/2026", noite)).toBeNull();
    expect(normalizarDataDeNascimento("06/11/2026", noite)).toBe("2026-11-06");
  });
});

describe("condicaoDeAniversarioSql", () => {
  it("usa o dia do Brasil e a coluna pedida", () => {
    const r = condicaoDeAniversarioSql('so."customerBirthDate"', new Date("2026-11-07T01:00:00Z"));
    expect([r.mes, r.dia]).toEqual([11, 6]);
    expect(r.sql).toContain('EXTRACT(MONTH FROM so."customerBirthDate") = :mes');
    expect(r.sql).not.toContain("= 29");
  });

  it("28/02 de ano comum inclui quem nasceu em 29/02", () => {
    const r = condicaoDeAniversarioSql('"birthDate"', new Date("2027-02-28T15:00:00Z"));
    expect(r.sql).toContain('EXTRACT(DAY FROM "birthDate") = 29');
  });
});
