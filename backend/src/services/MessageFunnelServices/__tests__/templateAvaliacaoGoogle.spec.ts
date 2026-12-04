import { templateAvaliacaoGoogle } from "../templateAvaliacaoGoogle";
import { linkDeAvaliacaoDoCadastro } from "../../../helpers/avaliacaoDoGoogle";

jest.mock("../../../models/Company", () => ({ findByPk: jest.fn() }));

describe("templateAvaliacaoGoogle", () => {
  it("sem link, não monta template (iria sem destino)", () => {
    expect(templateAvaliacaoGoogle(null)).toBeNull();
  });

  it("escreve o link no texto do modelo de Kanban, sem sobrar {{linkGoogle}}", () => {
    const t = templateAvaliacaoGoogle("https://g.page/r/abc/review");
    expect(t?.name).toBe("avaliacao_google");
    expect(t?.category).toBe("UTILITY");
    const corpo = t?.components.find((c: any) => c.type === "BODY");
    expect(corpo.text).toContain("https://g.page/r/abc/review");
    expect(corpo.text).not.toContain("{{");
    const botoes = t?.components.find((c: any) => c.type === "BUTTONS");
    expect(botoes.buttons).toEqual([{ type: "QUICK_REPLY", text: "Conta comigo!" }]);
  });
});

describe("linkDeAvaliacaoDoCadastro", () => {
  it("ausente não mexe; vazio apaga", () => {
    expect(linkDeAvaliacaoDoCadastro(undefined)).toBeUndefined();
    expect(linkDeAvaliacaoDoCadastro("  ")).toBeNull();
    expect(linkDeAvaliacaoDoCadastro(null)).toBeNull();
  });

  it("acrescenta https:// ao link colado sem esquema", () => {
    expect(linkDeAvaliacaoDoCadastro("g.page/r/abc/review")).toBe(
      "https://g.page/r/abc/review"
    );
  });

  it("link inválido é recusado com a frase", () => {
    expect(() => linkDeAvaliacaoDoCadastro("javascript:alert(1)")).toThrow();
  });
});
