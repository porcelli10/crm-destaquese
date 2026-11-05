import { cnpjValido, cpfValido, lerDocumento } from "../documento";

describe("documento (mesma régua do backend)", () => {
  it("CPF", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(cpfValido("529.982.247-24")).toBe(false);
    expect(cpfValido("111.111.111-11")).toBe(false);
  });
  it("CNPJ", () => {
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11.222.333/0001-80")).toBe(false);
  });
  it("tamanho que não é CPF nem CNPJ é inválido", () => {
    expect(lerDocumento("12345")).toEqual({ tipo: null, valido: false });
  });
});
