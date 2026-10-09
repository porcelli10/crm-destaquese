import { assinarTextoDoAgente } from "../assinaturaDoAgente";

describe("assinarTextoDoAgente", () => {
  it("assina no formato do painel", () => {
    expect(assinarTextoDoAgente("Oi!", true, "Lia")).toBe("*Lia:*\nOi!");
  });
  it("desligado, sem nome ou sem texto não assina", () => {
    expect(assinarTextoDoAgente("Oi!", false, "Lia")).toBe("Oi!");
    expect(assinarTextoDoAgente("Oi!", true, "  ")).toBe("Oi!");
    expect(assinarTextoDoAgente("", true, "Lia")).toBe("");
    expect(assinarTextoDoAgente(undefined, true, "Lia")).toBeUndefined();
  });
  it("tira asterisco e quebra de linha do nome", () => {
    expect(assinarTextoDoAgente("Oi", true, "*Li\na*")).toBe("*Li a:*\nOi");
  });
});
