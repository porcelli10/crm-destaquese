import { deveReenviar, temLink } from "../whatsappOfficialApi";

const erro = (code: number) => ({ response: { data: { error: { code } } } });

describe("reenvio no 131000", () => {
  it("131000 reenvia, com ou sem link", () => {
    expect(deveReenviar(erro(131000))).toBe(true);
  });
  it("outro código não reenvia", () => {
    expect(deveReenviar(erro(131047))).toBe(false);
  });
  it("erro de rede não reenvia", () => {
    expect(deveReenviar(new Error("timeout"))).toBe(false);
  });
  it("reconhece link", () => {
    expect(temLink("Acesse aqui: https://drive.google.com/x")).toBe(true);
    expect(temLink("veja www.site.com.br")).toBe(true);
    expect(temLink("Boa tarde amor")).toBe(false);
  });
});
