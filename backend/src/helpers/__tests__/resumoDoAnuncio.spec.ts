import resumoDoAnuncio, { LIMITE_DO_RESUMO } from "../resumoDoAnuncio";

describe("resumoDoAnuncio", () => {
  /*
   * O caso que motivou o helper: 229 dos 296 referrals da IBTECH têm o mesmo
   * headline "Saiba Mais!" — é o rótulo do botão, não o nome do anúncio. Quem
   * separa um anúncio do outro é a primeira linha do corpo.
   */
  it("prefere a primeira linha do corpo ao headline", () => {
    expect(
      resumoDoAnuncio({
        headline: "Saiba Mais!",
        body: "ECONOMIZE NO REPARO DO SEU APARELHO AQUI NA IBTECH!\n\nSeu aparelho precisa de conserto?"
      })
    ).toBe("ECONOMIZE NO REPARO DO SEU APARELHO AQUI NA IBTECH!");
  });

  it("pula linhas em branco no começo do corpo", () => {
    expect(resumoDoAnuncio({ body: "\n \n\nA linha que vale\noutra" })).toBe(
      "A linha que vale"
    );
  });

  it("cai no headline quando não há corpo", () => {
    expect(resumoDoAnuncio({ headline: "Anúncio no Status", body: "" })).toBe(
      "Anúncio no Status"
    );
    expect(resumoDoAnuncio({ headline: "Anúncio no Status" })).toBe(
      "Anúncio no Status"
    );
    expect(
      resumoDoAnuncio({ headline: "Anúncio no Status", body: "   \n  " })
    ).toBe("Anúncio no Status");
  });

  /*
   * Null e não "Anúncio": inventar a frase aqui a deixaria em português dentro
   * de qualquer idioma, e tira de quem monta a tela a decisão de como mostrar
   * um anúncio sem texto.
   */
  it("devolve null quando não há texto nenhum", () => {
    expect(resumoDoAnuncio({ headline: "", body: "" })).toBeNull();
    expect(resumoDoAnuncio({})).toBeNull();
    expect(resumoDoAnuncio(null)).toBeNull();
    expect(resumoDoAnuncio(undefined)).toBeNull();
  });

  /*
   * O corte existe por causa do payload do Kanban: 6.522 cards de uma vez, e
   * o corpo cru tem 529 caracteres em média.
   */
  it("corta o que passa do limite e marca com reticências", () => {
    const longa = "a".repeat(LIMITE_DO_RESUMO + 50);
    const resumo = resumoDoAnuncio({ body: longa }) as string;

    expect(resumo).toHaveLength(LIMITE_DO_RESUMO + 1); // + as reticências
    expect(resumo.endsWith("…")).toBe(true);
  });

  it("não corta nem marca o que cabe", () => {
    const exata = "b".repeat(LIMITE_DO_RESUMO);
    expect(resumoDoAnuncio({ body: exata })).toBe(exata);
  });

  it("não deixa espaço solto antes das reticências", () => {
    const resumo = resumoDoAnuncio({
      body: `${"c".repeat(LIMITE_DO_RESUMO - 1)} palavra cortada`
    }) as string;

    expect(resumo.endsWith(" …")).toBe(false);
    expect(resumo.endsWith("c…")).toBe(true);
  });
});
