import {
  casaComTermo,
  escaparLike,
  padraoDeBusca,
  palavrasDoTermo,
  termoDeBusca,
  textoDoAcerto,
  trechoDoResultado
} from "../buscaNaConversa";

describe("palavrasDoTermo", () => {
  it("quebra em palavras e descarta as de uma letra", () => {
    expect(palavrasDoTermo("boleto e pago")).toEqual(["boleto", "pago"]);
  });

  it("sem palavra de 2 letras, vale o termo inteiro", () => {
    expect(palavrasDoTermo("a b")).toEqual(["a b"]);
  });
});

describe("termoDeBusca", () => {
  it("normaliza: minúsculas, sem acento e sem espaço sobrando", () => {
    expect(termoDeBusca("  Reunião   AMANHÃ ")).toBe("reuniao amanha");
  });

  it("termo curto demais não busca", () => {
    expect(termoDeBusca("a")).toBeNull();
    expect(termoDeBusca("  ")).toBeNull();
    expect(termoDeBusca(undefined)).toBeNull();
    expect(termoDeBusca(null)).toBeNull();
  });

  it("duas letras já valem", () => {
    expect(termoDeBusca("pé")).toBe("pe");
  });
});

describe("escaparLike", () => {
  it("curinga digitado pela pessoa vira texto", () => {
    expect(escaparLike("50%")).toBe("50\\%");
    expect(escaparLike("a_b")).toBe("a\\_b");
    expect(escaparLike("c:\\x")).toBe("c:\\\\x");
  });

  it("o padrão procura o termo em qualquer lugar", () => {
    expect(padraoDeBusca("tela")).toBe("%tela%");
    expect(padraoDeBusca("10%")).toBe("%10\\%%");
  });
});

describe("casaComTermo", () => {
  it("ignora acento e maiúscula nos dois lados", () => {
    expect(casaComTermo("Câmera TRASEIRA", "camera")).toBe(true);
    expect(casaComTermo("camera", termoDeBusca("CÂMERA") as string)).toBe(true);
    expect(casaComTermo("outra coisa", "camera")).toBe(false);
  });
});

describe("textoDoAcerto", () => {
  it("usa o corpo quando o termo está nele", () => {
    expect(textoDoAcerto("orçamento da tela", "outra", "tela")).toBe(
      "orçamento da tela"
    );
  });

  it("usa a transcrição quando foi ela que casou (áudio não tem corpo)", () => {
    expect(textoDoAcerto("", "quero trocar a bateria", "bateria")).toBe(
      "quero trocar a bateria"
    );
  });

  it("nunca mostra texto que não contém o termo quando um dos dois contém", () => {
    expect(textoDoAcerto("foto", "fala da bateria", "bateria")).toBe(
      "fala da bateria"
    );
  });
});

describe("trechoDoResultado", () => {
  it("texto curto volta inteiro, com espaços colapsados", () => {
    expect(trechoDoResultado("oi  tudo\nbem", "tudo")).toBe("oi tudo bem");
  });

  it("texto longo é cortado EM VOLTA do acerto, com o original (acento e maiúscula)", () => {
    const texto = `${"x".repeat(200)} Reunião marcada ${"y".repeat(200)}`;
    const trecho = trechoDoResultado(texto, "reuniao", 60);

    expect(trecho).toContain("Reunião");
    expect(trecho.startsWith("…")).toBe(true);
    expect(trecho.endsWith("…")).toBe(true);
    expect(trecho.length).toBeLessThanOrEqual(64);
  });

  it("acerto no começo não ganha reticências na frente", () => {
    const trecho = trechoDoResultado(`tela ${"z".repeat(300)}`, "tela", 60);
    expect(trecho.startsWith("tela")).toBe(true);
    expect(trecho.endsWith("…")).toBe(true);
  });

  it("texto vazio devolve vazio", () => {
    expect(trechoDoResultado(null, "tela")).toBe("");
  });
});
