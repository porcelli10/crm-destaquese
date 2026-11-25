import { lidaSoPeloVendedorLigada } from "../lidaSoPeloVendedor";

describe("lidaSoPeloVendedorLigada", () => {
  it("só 'enabled' liga; ausente e qualquer outro valor deixam desligado", () => {
    expect(lidaSoPeloVendedorLigada("enabled")).toBe(true);
    expect(lidaSoPeloVendedorLigada(" enabled ")).toBe(true);
    expect(lidaSoPeloVendedorLigada("disabled")).toBe(false);
    expect(lidaSoPeloVendedorLigada(undefined)).toBe(false);
    expect(lidaSoPeloVendedorLigada("")).toBe(false);
  });
});
