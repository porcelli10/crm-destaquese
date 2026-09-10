import { DESTINO, destinoDaRota } from "../destinoDaRota";

describe("rota privada", () => {
  it("manda quem não entrou para o login", () => {
    expect(destinoDaRota({ isAuth: false, isPrivate: true })).toBe(
      DESTINO.LOGIN
    );
  });

  it("mostra a tela para quem está logado", () => {
    expect(destinoDaRota({ isAuth: true, isPrivate: true })).toBe(DESTINO.TELA);
  });
});

describe("rota de entrada (login, signup, esqueci a senha)", () => {
  it("mostra a tela para quem não entrou", () => {
    expect(destinoDaRota({ isAuth: false })).toBe(DESTINO.TELA);
  });

  it("manda quem JÁ está logado para o painel", () => {
    // É o comportamento desejado aqui: quem entrou não tem o que fazer na tela
    // de login.
    expect(destinoDaRota({ isAuth: true })).toBe(DESTINO.PAINEL);
  });
});

describe("rota PÚBLICA", () => {
  /*
   * O caso que estava quebrado. O acompanhamento da O.S. e a roleta são abertos
   * pelo cliente da loja (sem login) E por quem trabalha na loja (logado). Sem o
   * `isPublic` a segunda pessoa caía no painel, e o link parecia quebrado.
   */
  it("mostra a tela para quem não entrou", () => {
    expect(destinoDaRota({ isAuth: false, isPublic: true })).toBe(DESTINO.TELA);
  });

  it("mostra a tela TAMBÉM para quem está logado", () => {
    expect(destinoDaRota({ isAuth: true, isPublic: true })).toBe(DESTINO.TELA);
  });

  it("público não vira privado por acidente", () => {
    // Se alguém marcar as duas, `isPrivate` manda — e aí a página deixa de ser
    // alcançável pelo cliente. O teste existe para essa combinação ser uma
    // decisão, não uma surpresa.
    expect(destinoDaRota({ isAuth: false, isPrivate: true, isPublic: true })).toBe(
      DESTINO.LOGIN
    );
  });
});

describe("chamada sem argumento", () => {
  it("não estoura, e cai na tela", () => {
    expect(destinoDaRota()).toBe(DESTINO.TELA);
  });
});
