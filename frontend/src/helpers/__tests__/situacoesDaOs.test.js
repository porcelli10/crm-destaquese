import { opcoesDeSituacao, rotuloDaOs, corDaOs } from "../serviceOrders";

jest.mock("../../services/api", () => ({ __esModule: true, default: {} }));

describe("situações da O.S. na tela", () => {
  it("cada situação entra logo depois da etapa a que equivale", () => {
    const ops = opcoesDeSituacao([
      { id: 7, name: "Aguardando peça", baseStatus: "aprovado", color: "#f00" },
      { id: 8, name: "Na bancada", baseStatus: "aprovado", color: "#0f0" },
    ]);
    const valores = ops.map((o) => o.value);
    const i = valores.indexOf("aprovado");
    expect(valores.slice(i, i + 3)).toEqual(["aprovado", "s:7", "s:8"]);
    expect(ops.find((o) => o.value === "s:7")).toMatchObject({ status: "aprovado", situacao: true });
  });

  it("o nome e a cor preferem a situação, inclusive no resumo do atendimento", () => {
    expect(rotuloDaOs({ status: "aprovado", situation: { name: "Na bancada", color: "#0f0" } })).toBe("Na bancada");
    expect(rotuloDaOs({ status: "aprovado", situacao: { nome: "Na bancada", cor: "#0f0" } })).toBe("Na bancada");
    expect(rotuloDaOs({ status: "aprovado" })).toBe("Aprovado");
    expect(corDaOs({ status: "aprovado", situation: { color: "#0f0" } })).toBe("#0f0");
  });
});
