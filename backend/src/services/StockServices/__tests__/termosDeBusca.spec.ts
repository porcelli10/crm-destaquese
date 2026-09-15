import { GRUPOS } from "../extrairModelos";
import { SINONIMOS_DE_BUSCA, termosDeBusca } from "../termosDeBusca";

const CONECTOR = SINONIMOS_DE_BUSCA[0];

describe("termosDeBusca", () => {
  it("palavra comum vira um termo com ela mesma", () => {
    expect(termosDeBusca("tela moto 11")).toEqual([
      ["tela"],
      ["moto"],
      ["11"]
    ]);
  });

  it("já sai minúsculo, sem acento e sem espaço sobrando", () => {
    expect(termosDeBusca("  CÂMERA   Frontal ")).toEqual([
      ["camera"],
      ["frontal"]
    ]);
  });

  it("vazio e só espaço não produzem termo", () => {
    expect(termosDeBusca("")).toEqual([]);
    expect(termosDeBusca("   ")).toEqual([]);
  });

  /*
   * O caso da Alfa: 274 produtos "CONECTOR DE CARGA" cadastrados como
   * "C-C FLEX <modelo>", e "dock" em nenhum dos 2.446 itens. O cliente pede
   * "dock" 131 vezes em 60 dias.
   */
  describe("o conector de carga tem os nomes do cliente e os do cadastro", () => {
    it('"dock" sozinho expande para o grupo inteiro', () => {
      expect(termosDeBusca("dock")).toEqual([CONECTOR]);
      expect(CONECTOR).toEqual(expect.arrayContaining(["c-c", "c/c"]));
      expect(CONECTOR).toEqual(expect.arrayContaining(["conector de carga"]));
    });

    it('"dock de carga" é UMA frase, não três palavras', () => {
      // Como três palavras, "carga" barraria o "C-C FLEX", que não a tem.
      expect(termosDeBusca("dock de carga")).toEqual([CONECTOR]);
    });

    it("a frase mais longa ganha da curta, e o resto continua exigido", () => {
      expect(termosDeBusca("dock de carga moto 11")).toEqual([
        CONECTOR,
        ["moto"],
        ["11"]
      ]);
    });

    it("funciona no meio da busca e com a grafia do cliente", () => {
      expect(termosDeBusca("moto 11 doc de carga")).toEqual([
        ["moto"],
        ["11"],
        CONECTOR
      ]);
      expect(termosDeBusca("conector de carga a25")).toEqual([
        CONECTOR,
        ["a25"]
      ]);
      expect(termosDeBusca("c-c a25")).toEqual([CONECTOR, ["a25"]]);
    });

    it('"de carga" sozinho NÃO é sinônimo — só a frase inteira', () => {
      expect(termosDeBusca("flex de tela")).toEqual([
        ["flex"],
        ["de"],
        ["tela"]
      ]);
    });
  });

  it('"bateria" aprende a forma abreviada do cadastro', () => {
    expect(termosDeBusca("bateria note 12")).toEqual([
      ["bateria", "bat"],
      ["note"],
      ["12"]
    ]);
  });

  /*
   * Duas listas sobre a mesma peça: esta (busca por substring) e o `GRUPOS`
   * do `exactPart`. Uma variante que a busca reconhece e o `exactPart` não
   * faria o agente ACHAR a peça e depois dizer que não é a mesma.
   */
  it("toda variante do conector também é reconhecida pelo exactPart", () => {
    const carga = GRUPOS.CARGA.map(v => v.toLowerCase());

    CONECTOR.forEach(variante => {
      expect(carga).toContain(variante);
    });
  });

  it("as variantes estão gravadas minúsculas e sem acento", () => {
    SINONIMOS_DE_BUSCA.flat().forEach(v => {
      expect(v).toBe(v.toLowerCase());
      expect(v).toMatch(/^[a-z0-9 /-]+$/);
    });
  });
});

describe("abreviações do cadastro", () => {
  it('"iphone" e "samsung" aprendem a forma curta que a Alfa usa', () => {
    expect(termosDeBusca("samsung a25 iphone 11")).toEqual([
      ["samsung", "sam"],
      ["a25"],
      ["iphone", "iph"],
      ["11"]
    ]);
  });

  it("a forma curta é substring da longa — uma variante cobre as duas", () => {
    SINONIMOS_DE_BUSCA.slice(1).forEach(([longa, curta]) => {
      expect(longa.includes(curta)).toBe(true);
    });
  });
});
