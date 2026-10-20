import { entradaQueAbreJanela, janelaAberta } from "../janelaDeConversa";

describe("entradaQueAbreJanela", () => {
  const conexao = "2026-10-19T19:33:41Z";

  it("descarta a entrada recebida antes de a conexão existir (histórico do app)", () => {
    expect(entradaQueAbreJanela("2026-10-19T14:29:31Z", conexao)).toBeNull();
  });

  it("mantém a entrada recebida depois da conexão", () => {
    expect(entradaQueAbreJanela("2026-10-20T12:05:31Z", conexao)).toBe(
      "2026-10-20T12:05:31Z"
    );
  });

  it("sem data da conexão, devolve a entrada como veio", () => {
    expect(entradaQueAbreJanela("2026-10-19T14:29:31Z", null)).toBe(
      "2026-10-19T14:29:31Z"
    );
  });

  it("sem entrada, nulo", () => {
    expect(entradaQueAbreJanela(null, conexao)).toBeNull();
  });

  it("o caso da Rei do Celular: 5h depois da mensagem do app, a janela está FECHADA", () => {
    const agora = new Date("2026-10-19T19:53:53Z").getTime();
    expect(janelaAberta("2026-10-19T14:29:31Z", agora)).toBe(true);
    expect(
      janelaAberta(entradaQueAbreJanela("2026-10-19T14:29:31Z", conexao), agora)
    ).toBe(false);
  });
});
