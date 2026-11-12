import { deveReenviarSemPrevia } from "../whatsappOfficialApi";

const erro = (code: number) => ({ response: { data: { error: { code } } } });

describe("deveReenviarSemPrevia", () => {
  it("131000 com link reenvia", () => {
    expect(deveReenviarSemPrevia("Acesse aqui: https://drive.google.com/x", erro(131000))).toBe(true);
    expect(deveReenviarSemPrevia("veja www.site.com.br", erro(131000))).toBe(true);
  });
  it("131000 sem link não reenvia (a prévia não é a causa)", () => {
    expect(deveReenviarSemPrevia("Boa tarde amor", erro(131000))).toBe(false);
  });
  it("outro código não reenvia, mesmo com link", () => {
    expect(deveReenviarSemPrevia("https://x.com", erro(131047))).toBe(false);
  });
  it("erro de rede não reenvia", () => {
    expect(deveReenviarSemPrevia("https://x.com", new Error("timeout"))).toBe(false);
  });
});
