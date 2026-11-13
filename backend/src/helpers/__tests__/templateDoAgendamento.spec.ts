import {
  templateDoCorpo,
  lerVariaveisDoAgendamento,
  variavelVazia
} from "../templateDoAgendamento";

describe("templateDoAgendamento", () => {
  it("nome em branco é agendamento de texto: as três colunas voltam a nulo", () => {
    expect(templateDoCorpo({ templateName: "  ", templateVariables: { "1": "x" } })).toEqual({
      templateName: null,
      templateLanguage: null,
      templateVariables: null
    });
  });

  it("guarda nome, idioma e só as variáveis válidas, chaveadas pelo número", () => {
    const t = templateDoCorpo({
      templateName: "lembrete",
      templateLanguage: "pt_BR",
      templateVariables: { "{{1}}": "{{firstName}}", "2": 3, x: "lixo", "3": { a: 1 } }
    });
    expect(t.templateName).toBe("lembrete");
    expect(JSON.parse(t.templateVariables as string)).toEqual({ "1": "{{firstName}}", "2": "3" });
  });

  it("aceita as variáveis como string JSON e cai no pt_BR sem idioma", () => {
    const t = templateDoCorpo({ templateName: "x", templateVariables: '{"1":"a"}' });
    expect(t.templateLanguage).toBe("pt_BR");
    expect(t.templateVariables).toBe('{"1":"a"}');
  });

  it("template sem variável grava nulo, não objeto vazio", () => {
    expect(templateDoCorpo({ templateName: "x", templateVariables: {} }).templateVariables).toBeNull();
  });

  it("JSON quebrado lido do banco vira nenhuma variável", () => {
    expect(lerVariaveisDoAgendamento("{quebrado")).toEqual({});
    expect(lerVariaveisDoAgendamento(null)).toEqual({});
  });

  it("acusa a variável que ficou vazia depois de resolver o contato", () => {
    expect(variavelVazia({ "1": "Ana", "2": "  " })).toBe("2");
    expect(variavelVazia({ "1": "Ana" })).toBeNull();
  });
});
