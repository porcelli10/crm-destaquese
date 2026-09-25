import {
  escolherSaudacao,
  saudacaoHabilitada,
  saudacaoAceitavel,
  saudacaoValida,
  LIMITE_DE_CARACTERES
} from "../saudacaoAoAceitar";

describe("escolherSaudacao", () => {
  it("o texto do atendente vence o da empresa", () => {
    expect(escolherSaudacao("Oi, sou a Hellen", "Padrão da loja")).toBe(
      "Oi, sou a Hellen"
    );
  });

  it("atendente sem texto cai no padrão da empresa", () => {
    expect(escolherSaudacao(null, "Padrão da loja")).toBe("Padrão da loja");
    expect(escolherSaudacao(undefined, "Padrão da loja")).toBe("Padrão da loja");
  });

  /*
   * O caso que decide o desenho: campo em branco é "não configurei", não
   * "não mandar nada". Lido como proibição, ele silenciaria a saudação de
   * quem nunca abriu o próprio cadastro — que é quase todo mundo.
   */
  it("atendente com texto SÓ DE ESPAÇOS cai no padrão, não silencia", () => {
    expect(escolherSaudacao("   \n  ", "Padrão da loja")).toBe("Padrão da loja");
  });

  it("sem texto em lugar nenhum devolve null", () => {
    expect(escolherSaudacao(null, null)).toBeNull();
    expect(escolherSaudacao("  ", "   ")).toBeNull();
  });

  it("apara as pontas, para não mandar quebra de linha solta", () => {
    expect(escolherSaudacao(null, "  Bem-vindo!  ")).toBe("Bem-vindo!");
  });
});

describe("saudacaoHabilitada", () => {
  it("só o enabled explícito liga", () => {
    expect(saudacaoHabilitada("enabled")).toBe(true);
  });

  /*
   * Ausente é DESLIGADO, e isto é o que impede um deploy de ligar a saudação
   * onde ninguém pediu. Duas das 59 empresas não têm a chave gravada.
   */
  it("ausente, nulo, vazio e qualquer outra coisa ficam desligados", () => {
    expect(saudacaoHabilitada(undefined)).toBe(false);
    expect(saudacaoHabilitada(null)).toBe(false);
    expect(saudacaoHabilitada("")).toBe(false);
    expect(saudacaoHabilitada("disabled")).toBe(false);
    expect(saudacaoHabilitada("true")).toBe(false);
    expect(saudacaoHabilitada("ENABLED")).toBe(false);
  });
});

describe("saudacaoAceitavel", () => {
  it("aceita ausente e vazio — é o 'não configurado'", () => {
    expect(saudacaoAceitavel(undefined)).toBe(true);
    expect(saudacaoAceitavel(null)).toBe(true);
    expect(saudacaoAceitavel("")).toBe(true);
  });

  it("aceita no limite e recusa acima dele", () => {
    expect(saudacaoAceitavel("a".repeat(LIMITE_DE_CARACTERES))).toBe(true);
    expect(saudacaoAceitavel("a".repeat(LIMITE_DE_CARACTERES + 1))).toBe(false);
  });

  it("mede o texto APARADO, não os espaços", () => {
    const noLimite = `  ${"a".repeat(LIMITE_DE_CARACTERES)}  `;
    expect(saudacaoAceitavel(noLimite)).toBe(true);
  });

  it("recusa o que não é texto", () => {
    expect(saudacaoAceitavel(42 as any)).toBe(false);
    expect(saudacaoAceitavel({} as any)).toBe(false);
  });
});

describe("saudacaoValida", () => {
  it("em branco vira NULO, nunca string vazia", () => {
    expect(saudacaoValida("")).toBeNull();
    expect(saudacaoValida("   ")).toBeNull();
    expect(saudacaoValida(null)).toBeNull();
    expect(saudacaoValida(undefined)).toBeNull();
  });

  it("guarda o texto aparado", () => {
    expect(saudacaoValida("  Olá!  ")).toBe("Olá!");
  });

  /*
   * A quebra de linha do MEIO fica: a saudação real da DicaCell tem três
   * linhas, e achatá-la mudaria a mensagem que o cliente recebe.
   */
  it("preserva a quebra de linha interna", () => {
    expect(saudacaoValida("📲 *BOM DIA!!!*\nMeu nome é *Hellen*")).toBe(
      "📲 *BOM DIA!!!*\nMeu nome é *Hellen*"
    );
  });
});
