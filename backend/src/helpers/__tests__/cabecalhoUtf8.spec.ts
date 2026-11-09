import { cabecalhoUtf8 } from "../cabecalhoUtf8";

describe("cabecalhoUtf8", () => {
  it("deixa ASCII puro como está", () => {
    expect(cabecalhoUtf8("Carlos Silva")).toBe("Carlos Silva");
    expect(cabecalhoUtf8("+55 62 99154-2025")).toBe("+55 62 99154-2025");
  });

  it("codifica emoji — o caso que o Node recusava no Title", () => {
    const r = cabecalhoUtf8("Fábio📶");
    expect(r).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(
      Buffer.from(r.slice("=?UTF-8?B?".length, -2), "base64").toString("utf8")
    ).toBe("Fábio📶");
  });

  it("codifica acento também: latin1 passaria no Node mas chegaria trocado", () => {
    expect(cabecalhoUtf8("João")).not.toBe("João");
    expect(cabecalhoUtf8("João")).toMatch(/^=\?UTF-8\?B\?/);
  });

  it("não tem caractere fora do ASCII no resultado", () => {
    // eslint-disable-next-line no-control-regex
    expect(cabecalhoUtf8("Ana 🌟 Café")).toMatch(/^[\x20-\x7E]+$/);
  });
});
