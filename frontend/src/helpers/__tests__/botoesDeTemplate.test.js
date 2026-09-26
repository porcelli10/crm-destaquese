import {
  MAX_BOTOES,
  MAX_CARACTERES_BOTAO,
  normalizarTextoDoBotao,
  erroDosBotoes,
  montarComponenteDeBotoes,
} from "../botoesDeTemplate";

describe("normalizarTextoDoBotao", () => {
  it("corta no limite da Meta", () => {
    const longo = "a".repeat(MAX_CARACTERES_BOTAO + 10);
    expect(normalizarTextoDoBotao(longo)).toHaveLength(MAX_CARACTERES_BOTAO);
  });

  it("tira quebra de linha (o botão é uma linha só)", () => {
    expect(normalizarTextoDoBotao("Aceitar\nagora")).toBe("Aceitar agora");
  });

  it("aguenta vazio e nulo", () => {
    expect(normalizarTextoDoBotao(undefined)).toBe("");
    expect(normalizarTextoDoBotao("")).toBe("");
  });
});

describe("erroDosBotoes", () => {
  it("sem botão está tudo certo (template segue como antes)", () => {
    expect(erroDosBotoes([])).toBe("");
    expect(erroDosBotoes(["", "  "])).toBe("");
  });

  it("aceita o caso do dia a dia", () => {
    expect(erroDosBotoes(["Aceitar", "Encerrar"])).toBe("");
  });

  it("recusa mais botões do que a Meta aceita", () => {
    const demais = Array(MAX_BOTOES + 1).fill(0).map((_, i) => `Botao ${i}`);
    expect(erroDosBotoes(demais)).toMatch(/no máximo/);
  });

  it("recusa botão longo demais", () => {
    expect(erroDosBotoes(["a".repeat(MAX_CARACTERES_BOTAO + 1)])).toMatch(/caracteres/);
  });

  it("recusa botão repetido, ignorando a caixa", () => {
    expect(erroDosBotoes(["Aceitar", "aceitar"])).toMatch(/mesmo texto/);
  });
});

describe("montarComponenteDeBotoes", () => {
  it("sem botão não manda BUTTONS (a Graph API recusa o vazio)", () => {
    expect(montarComponenteDeBotoes([])).toBeNull();
    expect(montarComponenteDeBotoes(["  "])).toBeNull();
  });

  it("monta no formato da Meta, descartando os vazios", () => {
    expect(montarComponenteDeBotoes(["Aceitar", "", " Encerrar "])).toEqual({
      type: "BUTTONS",
      buttons: [
        { type: "QUICK_REPLY", text: "Aceitar" },
        { type: "QUICK_REPLY", text: "Encerrar" },
      ],
    });
  });
});
