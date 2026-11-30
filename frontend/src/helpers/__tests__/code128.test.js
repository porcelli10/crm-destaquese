import {
  PADROES_CODE128,
  valoresCode128,
  barrasCode128,
  ZONA_DE_SILENCIO,
} from "../code128";

describe("Code 128 da etiqueta da O.S.", () => {
  it("a tabela tem 107 símbolos de 11 módulos (stop com 13) e barras em número par", () => {
    expect(PADROES_CODE128).toHaveLength(107);
    PADROES_CODE128.forEach((padrao, valor) => {
      const larguras = [...padrao].map(Number);
      const total = larguras.reduce((a, b) => a + b, 0);
      expect(total).toBe(valor === 106 ? 13 : 11);
      const barras = larguras.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0);
      expect(barras % 2).toBe(0);
    });
    expect(new Set(PADROES_CODE128.slice(0, 106)).size).toBe(106);
  });

  it("O.S. 1079: start C, 10, 79, verificador 67, stop", () => {
    // (105 + 10×1 + 79×2) mod 103 = 273 mod 103 = 67
    const valores = valoresCode128("1079");
    expect(valores).toEqual([105, 10, 79, 67, 106]);
    expect(valores.map((v) => PADROES_CODE128[v])).toEqual([
      "211232",
      "221312",
      "134111",
      "141122",
      "2331112",
    ]);
  });

  it("número ímpar começa em B e troca para C", () => {
    // (104 + 17×1 + 99×2 + 23×3) mod 103 = 388 mod 103 = 79
    expect(valoresCode128("123")).toEqual([104, 17, 99, 23, 79, 106]);
  });

  it("texto vai em B; caractere fora do ASCII não desenha", () => {
    expect(valoresCode128("AB")).toEqual([104, 33, 34, 102, 106]);
    expect(valoresCode128("é")).toBeNull();
    expect(valoresCode128("")).toBeNull();
  });

  it("as barras já trazem a zona de silêncio dos dois lados", () => {
    const { barras, largura } = barrasCode128("1079");
    // 4 símbolos de 11 + stop de 13 + 10 de cada lado
    expect(largura).toBe(4 * 11 + 13 + 2 * ZONA_DE_SILENCIO);
    expect(barras[0].x).toBe(ZONA_DE_SILENCIO);
    const ultima = barras[barras.length - 1];
    expect(ultima.x + ultima.w).toBe(largura - ZONA_DE_SILENCIO);
  });
});
