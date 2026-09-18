import { camposDaOsPelaFicha } from "../camposDaOsPelaFicha";

describe("camposDaOsPelaFicha", () => {
  it("nome preferido vence o alias, e a ficha vence o card", () => {
    const r = camposDaOsPelaFicha(
      [
        { name: "Aparelho/modelo", value: "iPhone 11" },
        { name: "Interesse", value: "trocar a tela" }
      ],
      [
        { name: "Modelo", value: "iPhone 12" },
        { name: "Problema relatado", value: "tela quebrada" },
        { name: "Marca", value: "Apple" }
      ]
    );
    // "Modelo" é o nome preferido: mesmo estando só no card, vence o
    // "Aparelho/modelo" da ficha. Já dentro do MESMO nome a ficha vence.
    expect(r.model).toBe("iPhone 12");
    expect(r.reportedIssue).toBe("tela quebrada");
    expect(r.brand).toBe("Apple");
    expect(r.equipmentType).toBeUndefined();
  });

  it("maiúscula e espaço não contam nos nomes; acento conta", () => {
    const r = camposDaOsPelaFicha([
      { name: "  TIPO DE EQUIPAMENTO ", value: "Celular" },
      { name: "endereco", value: "Rua X" }
    ]);
    expect(r.equipmentType).toBe("Celular");
    expect(r.address).toBeUndefined();
  });

  it("valor vazio não conta — nunca uma string vazia no PDF", () => {
    const r = camposDaOsPelaFicha([
      { name: "Marca", value: "   " },
      { name: "Problema", value: "" },
      { name: "Serviço", value: "formatação" }
    ]);
    expect(r.brand).toBeUndefined();
    expect(r.reportedIssue).toBe("formatação");
  });

  it("sem nada, devolve objeto vazio", () => {
    expect(camposDaOsPelaFicha([], [])).toEqual({});
  });
});
