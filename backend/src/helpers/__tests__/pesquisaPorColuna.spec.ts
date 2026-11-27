import {
  configDaAcao,
  lerConfigGravada,
  lerOpcao,
  respostaParaOpcao,
  corpoDaPesquisa,
  corpoDoPedido,
  NAO_REPETIR_DIAS_PADRAO,
  TEXTO_NEGATIVO_PADRAO
} from "../pesquisaPorColuna";

const LINK = "https://g.page/r/abc/review";

describe("pesquisaPorColuna", () => {
  describe("lerOpcao", () => {
    it("lê o texto do botão do template", () => {
      expect(lerOpcao("Excelente", "Excelente")).toBe(3);
      expect(lerOpcao("Boa", null)).toBe(2);
      expect(lerOpcao("Pode melhorar", "Pode melhorar")).toBe(1);
    });

    it("lê o id quando o template sai com payload", () => {
      expect(lerOpcao("qualquer", "pesquisa_coluna_1")).toBe(1);
    });

    it("aceita a opção digitada sozinha, com pontuação ou emoji", () => {
      expect(lerOpcao("excelente!")).toBe(3);
      expect(lerOpcao("  BOA  ")).toBe(2);
      expect(lerOpcao("bom 👍")).toBe(2);
      expect(lerOpcao("pode   melhorar.")).toBe(1);
    });

    it("frase com a palavra dentro NÃO é resposta", () => {
      expect(lerOpcao("boa tarde")).toBeNull();
      expect(lerOpcao("excelente atendimento, obrigado")).toBeNull();
      expect(lerOpcao("10")).toBeNull();
      expect(lerOpcao("")).toBeNull();
    });
  });

  describe("configDaAcao", () => {
    it("link para todos nasce ligado; só false explícito desliga", () => {
      expect(configDaAcao({ googleUrl: LINK }).linkParaTodos).toBe(true);
      expect(configDaAcao({ googleUrl: LINK, linkParaTodos: false }).linkParaTodos).toBe(false);
    });

    it("link colado sem esquema ganha https; lixo vira nulo", () => {
      expect(configDaAcao({ googleUrl: "g.page/r/abc/review" }).googleUrl).toBe(LINK);
      expect(configDaAcao({ googleUrl: "javascript:alert(1)" }).googleUrl).toBeNull();
    });

    it("dias fora da faixa caem no padrão", () => {
      expect(configDaAcao({ naoRepetirDias: "abc" }).naoRepetirDias).toBe(NAO_REPETIR_DIAS_PADRAO);
      expect(configDaAcao({ naoRepetirDias: 0 }).naoRepetirDias).toBe(0);
      expect(configDaAcao({ naoRepetirDias: "15" }).naoRepetirDias).toBe(15);
    });

    it("JSON gravado quebrado vira a config padrão", () => {
      expect(lerConfigGravada("{nao é json").linkParaTodos).toBe(true);
    });
  });

  describe("respostaParaOpcao", () => {
    const cfg = configDaAcao({ googleUrl: LINK });

    it("positiva leva o link no lugar do {{link}}", () => {
      const r = respostaParaOpcao(3, cfg);
      expect(r.comLink).toBe(true);
      expect(r.texto).toContain(LINK);
      expect(r.texto).not.toContain("{{link}}");
    });

    it("negativa com link para todos: desculpas + link no fim", () => {
      const r = respostaParaOpcao(1, cfg);
      expect(r.comLink).toBe(true);
      expect(r.texto.startsWith(TEXTO_NEGATIVO_PADRAO)).toBe(true);
      expect(r.texto).toContain(LINK);
    });

    it("negativa com link só para satisfeitos: sem link", () => {
      const r = respostaParaOpcao(1, configDaAcao({ googleUrl: LINK, linkParaTodos: false }));
      expect(r.comLink).toBe(false);
      expect(r.texto).not.toContain(LINK);
      expect(r.texto).not.toContain("{{link}}");
    });

    it("texto próprio sem {{link}} ganha o link no fim", () => {
      const r = respostaParaOpcao(2, configDaAcao({ googleUrl: LINK, textoPositivo: "Valeu!" }));
      expect(r.texto).toBe(`Valeu!\n${LINK}`);
    });
  });

  it("os textos dos templates levam a loja e o link fixos", () => {
    expect(corpoDaPesquisa("Megatron")).toContain("Aqui é da Megatron");
    expect(corpoDoPedido("Megatron", LINK)).toContain(LINK);
  });
});
