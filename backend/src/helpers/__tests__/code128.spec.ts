import { barrasCode128, valoresCode128, ZONA_DE_SILENCIO } from "../code128";

describe("Code 128 do PDF da O.S.", () => {
  it("número par vai inteiro em C: '1079' = start C, 10, 79, verificador 67, stop", () => {
    // 105 + 10×1 + 79×2 = 273; 273 mod 103 = 67.
    expect(valoresCode128("1079")).toEqual([105, 10, 79, 67, 106]);
  });

  it("número ímpar começa em B com o 1º dígito e troca para C", () => {
    // "107" = start B, "1" (17), code C (99), "07" (7).
    // 104 + 17×1 + 99×2 + 7×3 = 340; 340 mod 103 = 31.
    expect(valoresCode128("107")).toEqual([104, 17, 99, 7, 31, 106]);
  });

  it("um dígito só e texto vão em B; fora do ASCII imprimível devolve null", () => {
    expect(valoresCode128("7")).toEqual([104, 23, (104 + 23) % 103, 106]);
    expect(valoresCode128("OS-1")?.[0]).toBe(104);
    expect(valoresCode128("ação")).toBeNull();
    expect(valoresCode128("")).toBeNull();
    expect(valoresCode128(null)).toBeNull();
  });

  it("as barras somam os módulos certos, com zona de silêncio dos dois lados", () => {
    const r = barrasCode128("1079");
    // 4 símbolos de 11 módulos + stop de 13 + 10 de cada lado.
    expect(r?.largura).toBe(4 * 11 + 13 + 2 * ZONA_DE_SILENCIO);
    // 3 barras por símbolo, 4 no stop.
    expect(r?.barras).toHaveLength(4 * 3 + 4);
    expect(r?.barras[0]).toEqual({ x: ZONA_DE_SILENCIO, w: 2 });
  });
});
