import { MODELOS_DE_TEMPLATE, aplicarModelo } from "../modelosDeTemplate";

const variaveisDo = (corpo) => [...corpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1]);

describe("aplicarModelo — lembrete de agendamento", () => {
  it("preenche nome, categoria Utilidade, idioma e o nome da empresa no texto", () => {
    const f = aplicarModelo("lembrete_agendamento", "Leo Cell Imports");
    expect(f.name).toBe("lembrete_agendamento");
    expect(f.category).toBe("UTILITY");
    expect(f.language).toBe("pt_BR");
    expect(f.body).toContain("Aqui é a equipe Leo Cell Imports.");
    expect(f.body).toContain("marcado para {{2}}");
  });

  it("sem nome da empresa, o texto fica neutro (sem 'equipe .')", () => {
    const f = aplicarModelo("lembrete_agendamento", "  ");
    expect(f.body).not.toMatch(/equipe/);
    expect(f.body.startsWith("Olá, {{1}}! Passando")).toBe(true);
  });

  it("modelo inexistente devolve null", () => {
    expect(aplicarModelo("nao_existe", "X")).toBeNull();
  });
});

// Regras da Meta que reprovam o template DEPOIS da revisão — conferidas aqui
// para todo modelo da lista, inclusive os que entrarem depois.
describe.each(MODELOS_DE_TEMPLATE.map((m) => [m.id]))("regras da Meta — %s", (id) => {
  const f = aplicarModelo(id, "Loja Exemplo");
  const vars = variaveisDo(f.body);

  it("nome no formato da Meta (minúsculas, números e _)", () => {
    expect(f.name).toMatch(/^[a-z0-9_]+$/);
  });

  it("corpo não começa nem termina com variável", () => {
    expect(f.body.trim()).not.toMatch(/^\{\{/);
    expect(f.body.trim()).not.toMatch(/\}\}$/);
  });

  it("variáveis em sequência, sem duas coladas", () => {
    expect(vars).toEqual(vars.map((_, i) => String(i + 1)));
    expect(f.body).not.toMatch(/\}\}\s*\{\{/);
  });

  it("um exemplo para cada variável", () => {
    vars.forEach((v) => expect(String(f.examples[v] || "").trim()).not.toBe(""));
  });
});
