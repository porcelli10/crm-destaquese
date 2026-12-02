import { GRUPOS } from "../extrairModelos";
import {
  padroesDaVariante,
  SINONIMOS_DE_BUSCA,
  termosDeBusca
} from "../termosDeBusca";

const CONECTOR = SINONIMOS_DE_BUSCA[0];
const TAMPA = SINONIMOS_DE_BUSCA[1];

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

    it('alcança o cadastro "CONECTOR <modelo>" sem "de carga" (Km Multi 2026-12-02)', () => {
      expect(CONECTOR).toEqual(expect.arrayContaining(["conector"]));
      expect(termosDeBusca("conector de carga a54")).toEqual([CONECTOR, ["a54"]]);
      expect(termosDeBusca("dock de carga a54")).toEqual([CONECTOR, ["a54"]]);
      expect(termosDeBusca("conector a54")).toEqual([CONECTOR, ["a54"]]);
    });

    it('"de carga" sozinho NÃO é sinônimo — só a frase inteira', () => {
      // "de" solto é palavra de ligação e sai; "carga" não entra de carona.
      expect(termosDeBusca("flex de tela")).toEqual([["flex"], ["tela"]]);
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

  /*
   * Tampa de vidro de trás: o cliente pede "tela traseira", o catálogo escreve
   * "TAMPA"/"VIDRO TRASEIRO". Caso Rei do Celular 04/11 (lead Darlan, iPhone 13).
   */
  describe("a tampa traseira tem os nomes do cliente e os do cadastro", () => {
    it('"tela traseira" é UMA frase e expande para o grupo da tampa', () => {
      expect(termosDeBusca("tela traseira")).toEqual([TAMPA]);
      expect(TAMPA).toEqual(expect.arrayContaining(["tampa", "vidro traseiro"]));
    });

    it('"tela de tras"/"tela de traz" também caem no grupo', () => {
      expect(termosDeBusca("tela de tras")).toEqual([TAMPA]);
      expect(termosDeBusca("tela de traz")).toEqual([TAMPA]);
    });

    it("a frase ganha das palavras, e o modelo continua exigido", () => {
      expect(termosDeBusca("tela traseira iphone 13")).toEqual([
        TAMPA,
        ["iphone", "iph", "=ios"],
        ["13"]
      ]);
    });

    it('"tampa" sozinha alcança quem escreveu "vidro traseiro"', () => {
      expect(termosDeBusca("tampa a05")).toEqual([TAMPA, ["a05"]]);
    });

    it("a TELA da frente NÃO é afetada — só a frase traseira", () => {
      // "tela" solta segue palavra comum; nunca o grupo da tampa.
      expect(termosDeBusca("tela iphone 13")).toEqual([
        ["tela"],
        ["iphone", "iph", "=ios"],
        ["13"]
      ]);
    });

    it("toda variante da tampa também é reconhecida pelo exactPart", () => {
      const tampa = GRUPOS.TAMPA.map(v => v.toLowerCase());

      TAMPA.forEach(variante => {
        expect(tampa).toContain(variante);
      });
    });
  });

  it("as variantes estão gravadas minúsculas e sem acento", () => {
    SINONIMOS_DE_BUSCA.flat().forEach(v => {
      expect(v).toBe(v.toLowerCase());
      // "=" no começo marca palavra inteira; ver `padroesDaVariante`.
      expect(v).toMatch(/^=?[a-z0-9 /-]+$/);
    });
  });
});

describe("abreviações do cadastro", () => {
  it('"iphone" e "samsung" aprendem a forma curta que a Alfa usa', () => {
    expect(termosDeBusca("samsung a25 iphone 11")).toEqual([
      ["samsung", "sam"],
      ["a25"],
      ["iphone", "iph", "=ios"],
      ["11"]
    ]);
  });

  it("a forma curta é substring da longa — uma variante cobre as duas", () => {
    // Índices 0 (conector) e 1 (tampa) são grupos de SINÔNIMO de frase, não
    // pares abreviação longa/curta; as abreviações começam no índice 2.
    SINONIMOS_DE_BUSCA.slice(2).forEach(([longa, curta]) => {
      expect(longa.includes(curta)).toBe(true);
    });
  });
});

/*
 * 2026-09-24, Tupã: "carregador para iphone" achava 1 produto; os carregadores
 * de iPhone estão cadastrados como "... IPHONE ..." e "... IOS ...".
 */
describe("palavras de ligação e iphone = ios", () => {
  const IPHONE = ["iphone", "iph", "=ios"];

  it('"para" sai da busca; o resto continua exigido', () => {
    expect(termosDeBusca("carregador para iphone")).toEqual([
      ["carregador"],
      IPHONE
    ]);
    expect(termosDeBusca("capa pra moto g 54")).toEqual([
      ["capa"],
      ["moto"],
      ["g"],
      ["54"]
    ]);
  });

  it("modelo NÃO é palavra de ligação", () => {
    expect(termosDeBusca("tela iphone 11 pro max")).toEqual([
      ["tela"],
      IPHONE,
      ["11"],
      ["pro"],
      ["max"]
    ]);
    expect(termosDeBusca("carregador tipo c")).toEqual([
      ["carregador"],
      ["tipo"],
      ["c"]
    ]);
  });

  it("só palavra de ligação não vira busca vazia", () => {
    expect(termosDeBusca("de")).toEqual([["de"]]);
  });

  it('digitar "ios" também cai no grupo do iphone', () => {
    expect(termosDeBusca("carregador ios")).toEqual([["carregador"], IPHONE]);
  });

  it("ios é começo de palavra, nunca pedaço de acessórios", () => {
    const padroes = padroesDaVariante("=ios");
    // O LIKE traduzido para regex: "%" é qualquer coisa, o resto é literal.
    const paraRegex = (padrao: string) =>
      new RegExp(
        `^${padrao
          .split("%")
          .map(t => t.replace(/[^a-z0-9 ]/g, c => "\\" + c))
          .join(".*")}$`
      );
    const casa = (texto: string) => padroes.some(p => paraRegex(p).test(texto));

    expect(casa("carregador kaidi ios 3.0")).toBe(true);
    expect(casa("ios 2.4")).toBe(true);
    expect(casa("cabo usb-c/ios")).toBe(true);
    expect(casa("acessorios diversos")).toBe(false);
    expect(padroesDaVariante("iph")).toEqual(["%iph%"]);
  });
});
