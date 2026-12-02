import {
  configDaAcao,
  lerConfigGravada,
  lerOpcao,
  respostaParaOpcao,
  corpoDaPesquisa,
  corpoDoPedido,
  NAO_REPETIR_DIAS_PADRAO,
  TEXTO_NEGATIVO_PADRAO,
  TEXTO_BOA_PADRAO,
  vaiParaSuporte,
  momentoDoEnvio,
  rotuloDoMomento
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

  describe("linkPara: quem recebe o link", () => {
    it("sem linkPara, o campo antigo decide (false = só as positivas)", () => {
      expect(configDaAcao({}).linkPara).toBe("todos");
      expect(configDaAcao({ linkParaTodos: false }).linkPara).toBe("positivas");
      expect(configDaAcao({ linkParaTodos: false, linkPara: "excelente" }).linkPara).toBe("excelente");
      expect(configDaAcao({ linkPara: "qualquer" }).linkPara).toBe("todos");
      expect(configDaAcao({ linkPara: "excelente" }).linkParaTodos).toBe(false);
    });

    it("só Excelente: Excelente leva o link, Boa leva o texto próprio sem link", () => {
      const cfg = configDaAcao({ googleUrl: LINK, linkPara: "excelente" });
      expect(respostaParaOpcao(3, cfg).comLink).toBe(true);
      const boa = respostaParaOpcao(2, cfg);
      expect(boa.comLink).toBe(false);
      expect(boa.texto).toBe(TEXTO_BOA_PADRAO);
      const ruim = respostaParaOpcao(1, cfg);
      expect(ruim.comLink).toBe(false);
      expect(ruim.texto).toBe(TEXTO_NEGATIVO_PADRAO);
    });

    it("Boa vai para o Suporte só quando o link é só de Excelente", () => {
      const so = configDaAcao({ linkPara: "excelente" });
      const positivas = configDaAcao({ linkPara: "positivas" });
      expect(vaiParaSuporte(1, positivas)).toBe(true);
      expect(vaiParaSuporte(2, positivas)).toBe(false);
      expect(vaiParaSuporte(2, so)).toBe(true);
      expect(vaiParaSuporte(3, so)).toBe(false);
    });
  });

  describe("momentoDoEnvio: dias depois, horário de Brasília", () => {
    // 02/12/2026 é quarta-feira.
    const brt = (iso: string) => Date.parse(`${iso}-03:00`);

    it("sem atraso é agora (null)", () => {
      expect(momentoDoEnvio(brt("2026-12-02T15:00:00"), configDaAcao({}))).toBeNull();
    });

    it("1 dia: amanhã no horário escolhido, contado no dia de Brasília", () => {
      const cfg = configDaAcao({ atrasoDias: 1, horarioEnvio: "10:00" });
      expect(momentoDoEnvio(brt("2026-12-02T15:00:00"), cfg)).toBe(brt("2026-12-03T10:00:00"));
      // 23h50 de quarta em Brasília já é quinta em UTC: o dia é o de Brasília.
      expect(momentoDoEnvio(brt("2026-12-02T23:50:00"), cfg)).toBe(brt("2026-12-03T10:00:00"));
    });

    it("domingo passa para segunda, inclusive na virada do mês", () => {
      const cfg = configDaAcao({ atrasoDias: 1, horarioEnvio: "09:30" });
      // sábado 05/12 → domingo 06/12 → segunda 07/12
      expect(momentoDoEnvio(brt("2026-12-05T11:00:00"), cfg)).toBe(brt("2026-12-07T09:30:00"));
      // sábado 30/01/2027 + 1 = domingo 31/01 → segunda 01/02
      expect(momentoDoEnvio(brt("2027-01-30T11:00:00"), cfg)).toBe(brt("2027-02-01T09:30:00"));
    });

    it("horário inválido cai em 10:00; atraso fora da faixa vira agora", () => {
      expect(configDaAcao({ horarioEnvio: "25:00" }).horarioEnvio).toBe("10:00");
      expect(configDaAcao({ atrasoDias: 99 }).atrasoDias).toBe(0);
      expect(configDaAcao({ atrasoDias: "2" }).atrasoDias).toBe(2);
    });

    it("rótulo em Brasília", () => {
      expect(rotuloDoMomento(brt("2026-12-03T10:00:00"))).toBe("03/12 às 10:00");
    });
  });

  it("os textos dos templates levam a loja e o link fixos", () => {
    expect(corpoDaPesquisa("Megatron")).toContain("Aqui é da Megatron");
    expect(corpoDoPedido("Megatron", LINK)).toContain(LINK);
  });
});
