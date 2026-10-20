import {
  AGRADECIMENTO_PADRAO,
  LIMITE_DO_TEXTO,
  PERGUNTA_PADRAO,
  ESCALA,
  idDaOpcao,
  lerNota,
  pesquisaLigada,
  rotuloDaNota,
  textoDaPergunta,
  textoOuPadrao
} from "../pesquisaDeSatisfacao";

describe("pesquisaDeSatisfacao", () => {
  describe("lerNota", () => {
    it("lê o id da opção da lista", () => {
      expect(lerNota("qualquer coisa", "pesquisa_nota_4")).toBe(4);
      expect(lerNota("", idDaOpcao(1))).toBe(1);
    });

    it("lê o número sozinho, com pontuação ou com o rótulo", () => {
      expect(lerNota("5")).toBe(5);
      expect(lerNota(" 3 ")).toBe(3);
      expect(lerNota("5!")).toBe(5);
      expect(lerNota("2.")).toBe(2);
      expect(lerNota("4 - Bom")).toBe(4);
      expect(lerNota("1 - Péssimo")).toBe(1);
      expect(lerNota("5 ⭐")).toBe(5);
    });

    it("o título de cada opção da escala é lido como a própria nota", () => {
      for (const o of ESCALA) {
        expect(lerNota(rotuloDaNota(o.nota))).toBe(o.nota);
      }
    });

    /*
     * O caso caro: uma frase com um número dentro não é nota. Ela seria
     * engolida pela pesquisa e o atendimento não reabriria.
     */
    it("frase com número dentro NÃO é nota", () => {
      expect(lerNota("5 minutos")).toBeNull();
      expect(lerNota("3 parcelas")).toBeNull();
      expect(lerNota("quero 2")).toBeNull();
      expect(lerNota("3-5")).toBeNull();
      expect(lerNota("10")).toBeNull();
      expect(lerNota("0")).toBeNull();
      expect(lerNota("6")).toBeNull();
      expect(lerNota("ótimo")).toBeNull();
      expect(lerNota("")).toBeNull();
      expect(lerNota(null, null)).toBeNull();
    });

    it("id que não é da pesquisa não vale", () => {
      expect(lerNota("", "pesquisa_nota_9")).toBeNull();
      expect(lerNota("", "outra_lista_5")).toBeNull();
    });
  });

  it("ausente é desligada", () => {
    expect(pesquisaLigada(undefined)).toBe(false);
    expect(pesquisaLigada("disabled")).toBe(false);
    expect(pesquisaLigada("enabled")).toBe(true);
  });

  it("texto vazio ou grande demais cai no padrão", () => {
    expect(textoOuPadrao("", PERGUNTA_PADRAO)).toBe(PERGUNTA_PADRAO);
    expect(textoOuPadrao("   ", AGRADECIMENTO_PADRAO)).toBe(
      AGRADECIMENTO_PADRAO
    );
    expect(textoOuPadrao("x".repeat(LIMITE_DO_TEXTO + 1), PERGUNTA_PADRAO)).toBe(
      PERGUNTA_PADRAO
    );
    expect(textoOuPadrao(" Como foi? ", PERGUNTA_PADRAO)).toBe("Como foi?");
  });

  it("o texto da pergunta traz a escala inteira e diz o que fazer", () => {
    const texto = textoDaPergunta("Como foi?");
    for (const o of ESCALA) {
      expect(texto).toContain(`*${o.nota}* - ${o.rotulo}`);
    }
    expect(texto).toContain("Responda só com o número");
  });

  // A Meta recusa a lista inteira se um título passar de 24 caracteres.
  it("os títulos das opções cabem na lista do WhatsApp", () => {
    for (const o of ESCALA) {
      expect(rotuloDaNota(o.nota).length).toBeLessThanOrEqual(24);
    }
  });
});
