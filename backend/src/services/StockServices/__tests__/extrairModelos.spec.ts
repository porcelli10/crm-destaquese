import {
  extrairModelos,
  modeloServe,
  pecaServeModelo,
  pecaServeTipo
} from "../extrairModelos";

/*
 * Os nomes dos casos vêm do catálogo REAL da Tupã (2026-08-24) — inclusive o
 * que derrubou o gpt-4.1-mini: a frontal NOTE 11/11S/12S cotada para quem
 * pediu Note 12.
 */

describe("extrairModelos", () => {
  it("extrai vários modelos separados por hífen", () => {
    const r = extrairModelos("FRONTAL NOTE 11 4G - NOTE 11S - NOTE 12S S/ ARO INCELL");
    expect(r.modelos).toEqual(["NOTE 11 4G", "NOTE 11S", "NOTE 12S"]);
    expect(r.confianca).toBe("alta");
  });

  it("extrai modelos separados por barra e remove qualidade", () => {
    const r = extrairModelos("FRONTAL NOTE 11 4G/NOTE 11S 4G/NOTE 12S/ M4 PRO  S/ ARO OLED");
    expect(r.modelos).toEqual(["NOTE 11 4G", "NOTE 11S 4G", "NOTE 12S", "M4 PRO"]);
    expect(r.confianca).toBe("alta");
  });

  it("segmento que começa em número herda a família do anterior", () => {
    const r = extrairModelos("FRONTAL IPHONE 12-12 PRO OLED DR");
    expect(r.modelos).toEqual(["IPHONE 12", "IPHONE 12 PRO"]);
    expect(r.confianca).toBe("alta");
  });

  it("ignora código interno entre parênteses", () => {
    const r = extrairModelos("PLACA DE CARGA NOTE 12 4G (150)");
    expect(r.modelos).toEqual(["NOTE 12 4G"]);
    expect(r.confianca).toBe("alta");
  });

  it("código de célula de bateria não vira modelo", () => {
    const r = extrairModelos("BN5M BATERIA NOTE 12 4G / NOTE 12 5G MECHANIC");
    expect(r.modelos).toEqual(["NOTE 12 4G", "NOTE 12 5G"]);
    expect(r.confianca).toBe("alta");
  });

  it("peça sem modelo (genérica) devolve lista vazia com confiança alta", () => {
    const r = extrairModelos("PELICULA");
    expect(r.modelos).toEqual([]);
    expect(r.confianca).toBe("alta");
  });

  it("nome fora do padrão sai com confiança baixa", () => {
    const r = extrairModelos("TELA SAMSUNG BOA");
    expect(r.modelos).toEqual([]);
    expect(r.confianca).toBe("baixa");
  });

  it("aro em qualquer grafia não vira modelo nem quebra a separação", () => {
    const r = extrairModelos("FRONTAL A13 4G C/ARO ORIGINAL CHINA");
    expect(r.modelos).toEqual(["A13 4G"]);
    expect(r.confianca).toBe("alta");
  });

  it("tipo de peça composto sai inteiro", () => {
    const r = extrairModelos("Camera Frontal NOTE 12 (493)");
    expect(r.modelos).toEqual(["NOTE 12"]);
    expect(r.confianca).toBe("alta");
  });
});

describe("modeloServe", () => {
  it('"IPHONE 8G" do catálogo é o iPhone 8 (Tigre 11/09 e 23/09)', () => {
    expect(modeloServe("iPhone 8", "IPHONE 8G")).toBe(true);
    expect(modeloServe("iPhone 8G", "IPHONE 8")).toBe(true);
    expect(modeloServe("iPhone 7", "IPHONE 7G")).toBe(true);
    expect(modeloServe("iPhone 8", "IPHONE 8 PLUS")).toBe(false);
    expect(modeloServe("iPhone 8", "IPHONE SE 2020")).toBe(false);
    // banda separada continua banda
    expect(modeloServe("iPhone 12", "IPHONE 12 5G")).toBe(true);
    expect(modeloServe("iPhone 1", "IPHONE 12 5G")).toBe(false);
  });
  it("variante 4G/5G do mesmo modelo serve", () => {
    expect(modeloServe("note 12", "NOTE 12 4G")).toBe(true);
    expect(modeloServe("NOTE 12 4G", "NOTE 12 4G")).toBe(true);
  });

  it("sufixo de letra é OUTRO aparelho — o caso que derrubou o mini", () => {
    expect(modeloServe("note 12", "NOTE 12S")).toBe(false);
    expect(modeloServe("iphone 12", "IPHONE 12 MINI")).toBe(false);
    expect(modeloServe("iphone 12 mini", "IPHONE 12")).toBe(false);
  });

  it("Pro/Max são outro aparelho", () => {
    expect(modeloServe("note 12", "NOTE 12 PRO")).toBe(false);
    expect(modeloServe("iphone 12 pro", "IPHONE 12 PRO MAX")).toBe(false);
  });

  it("acento e caixa não contam", () => {
    expect(modeloServe("Moto G54", "MOTO G54 5G")).toBe(true);
  });

  // 25/08/2026: o agente manda o modelo como o cliente falou, e o cliente fala
  // com marca. Sem isto o CRM negava a placa de carga do próprio aparelho.
  describe("marca na frente", () => {
    it("marca sobrando no pedido não reprova a peça certa", () => {
      expect(modeloServe("Moto Edge 30 Neo", "EDGE 30 NEO")).toBe(true);
      expect(modeloServe("Samsung A16", "A16 4G")).toBe(true);
      expect(modeloServe("Galaxy A16", "A16")).toBe(true);
      expect(modeloServe("Apple iPhone 13", "IPHONE 13")).toBe(true);
    });

    it("marca sobrando no ITEM também não reprova", () => {
      expect(modeloServe("A16", "SAMSUNG A16 4G")).toBe(true);
      expect(modeloServe("Edge 30 Neo", "MOTO EDGE 30 NEO")).toBe(true);
    });

    it("o descarte NÃO alcança a família, que identifica o aparelho", () => {
      expect(modeloServe("Edge 30 Neo", "EDGE 40 NEO")).toBe(false);
      expect(modeloServe("Moto One Fusion", "ONE FUSION PLUS")).toBe(false);
    });

    it("com marca descartada, variante e sufixo seguem barrados", () => {
      expect(modeloServe("Samsung Note 12", "NOTE 12S")).toBe(false);
      expect(modeloServe("Apple iPhone 12", "IPHONE 12 MINI")).toBe(false);
      expect(modeloServe("Moto G54", "G55")).toBe(false);
    });

    it("pedido que é SÓ marca não serve nada", () => {
      expect(modeloServe("samsung", "A16 4G")).toBe(false);
      expect(modeloServe("moto", "MOTO G54")).toBe(false);
    });
  });
});

describe("pecaServeModelo", () => {
  it("sem lista extraída devolve null (não sei), nunca false", () => {
    expect(pecaServeModelo("note 12", null)).toBeNull();
    expect(pecaServeModelo("note 12", [])).toBeNull();
  });

  it("qualquer modelo da lista servindo basta", () => {
    expect(pecaServeModelo("note 12", ["NOTE 12 4G", "POCO X5"])).toBe(true);
    expect(pecaServeModelo("note 12", ["NOTE 11 4G", "NOTE 12S"])).toBe(false);
  });
});

describe("pecaServeTipo", () => {
  // O caso de 24/08/2026: pediu TELA do J8 e o catálogo devolveu a CÂMERA
  // frontal do J8 — aparelho certo, peça errada, e o exactModel confirmava.
  it("tela não é câmera frontal", () => {
    expect(pecaServeTipo("tela", "Camera Frontal Samsung J8 (478)")).toBe(
      false
    );
    expect(pecaServeTipo("frontal", "Camera Frontal Samsung J8")).toBe(false);
    expect(pecaServeTipo("tela", "FRONTAL J8 OLED")).toBe(true);
  });

  it("sinônimos do balcão caem no mesmo grupo", () => {
    expect(pecaServeTipo("tela", "FRONTAL A13 4G")).toBe(true);
    expect(pecaServeTipo("display", "FRONTAL A13 4G")).toBe(true);
    expect(pecaServeTipo("dock de carga", "PLACA DE CARGA EDGE 30 NEO")).toBe(
      true
    );
    expect(pecaServeTipo("sub", "PLACA DE CARGA A05")).toBe(true);
    expect(
      pecaServeTipo("conector de carga", "FLEX DE CARGA IPHONE 13")
    ).toBe(true);
  });

  it("peças diferentes do mesmo aparelho não se confundem", () => {
    expect(pecaServeTipo("bateria", "FRONTAL A13 4G")).toBe(false);
    expect(pecaServeTipo("tela", "TAMPA NOTE 13 4G PRETA")).toBe(false);
    expect(pecaServeTipo("camera", "LENTE CAMERA IPHONE 13 (KIT)")).toBe(false);
    expect(pecaServeTipo("lente", "LENTE CAMERA IPHONE 13 (KIT)")).toBe(true);
  });

  /*
   * "tela traseira" é a TAMPA de vidro de trás, não a TELA da frente — caso
   * Rei do Celular 04/11 (lead Darlan): pediu "tela traseira iPhone 13" e a
   * peça estava cadastrada como "Tampa iPhone 13". Antes, a frase casava o
   * prefixo "TELA" e o exactPart cortava a Tampa achada na busca.
   */
  it('"tela traseira" é a tampa, não a tela da frente', () => {
    expect(pecaServeTipo("tela traseira", "TAMPA IPHONE 13")).toBe(true);
    expect(pecaServeTipo("tela de tras", "VIDRO TRASEIRO IPHONE 13")).toBe(true);
    expect(pecaServeTipo("tela de traz", "TAMPA TRASEIRA A05")).toBe(true);
    // Não vira tela da frente:
    expect(pecaServeTipo("tela traseira", "FRONTAL IPHONE 13")).toBe(false);
    // E a TELA da frente segue tela, intacta:
    expect(pecaServeTipo("tela", "FRONTAL IPHONE 13")).toBe(true);
    expect(pecaServeTipo("tela", "TAMPA IPHONE 13")).toBe(false);
  });

  it("peça não reconhecida devolve null (não sei), nunca false", () => {
    expect(pecaServeTipo("", "FRONTAL A13")).toBeNull();
    expect(pecaServeTipo("tela", "PRODUTO SEM PADRAO 123")).toBeNull();
    expect(pecaServeTipo("coisinha", "FRONTAL A13")).toBeNull();
    // "flex" sozinho é ambíguo de propósito: de carga? de power? do flash?
    expect(pecaServeTipo("flex", "FLEX POWER M31")).toBeNull();
  });
});

/*
 * Os nomes da Alfa, antes e depois de a loja renomear no Nex (2026-09-15).
 * Com "DOCK" sozinho na lista de tipos, sobrava "CARGA INFINIX 8I" como
 * modelo — e o `exactModel` negaria a peça certa.
 */
describe("os nomes do Nex da Alfa", () => {
  it("DOCK CARGA <modelo>", () => {
    expect(extrairModelos("DOCK CARGA INFINIX 8I").modelos).toEqual([
      "INFINIX 8I"
    ]);
    expect(extrairModelos("DOCK CARGA SAMSUNG A06 4G").modelos).toEqual([
      "SAMSUNG A06 4G"
    ]);
  });

  it("a palavra repetida do cadastro não vira modelo", () => {
    // O "=" como separador de modelos é outro assunto; o que este teste
    // trava é a palavra repetida não entrar no modelo.
    const { modelos } = extrairModelos("DOCK CARGA CARGA 9A=9C=9I=10C=POCO C3");
    expect(modelos).toHaveLength(1);
    expect(modelos[0].startsWith("CARGA")).toBe(false);
    expect(modelos[0]).toContain("9A");
  });

  it("C-C FLEX e C-C SOLTO, as grafias antigas", () => {
    expect(extrairModelos("C-C FLEX IPH 11 PRO").modelos).toEqual([
      "IPH 11 PRO"
    ]);
    expect(extrairModelos("C-C SOLTO LG K9").modelos).toEqual(["LG K9"]);
    expect(extrairModelos("DOCK CARGA SOLTO LG K9").modelos).toEqual(["LG K9"]);
    expect(extrairModelos("C/C FLEX INFINIX HOT 11S").modelos).toEqual([
      "INFINIX HOT 11S"
    ]);
  });
});
