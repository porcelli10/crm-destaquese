import {
  extrairModelos,
  modeloServe,
  pecaServeModelo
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
