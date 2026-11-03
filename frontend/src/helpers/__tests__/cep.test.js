import { digitosDoCep, formatarCep, montarEndereco } from "../cep";

const BASE = { cep: "01310100", logradouro: "Avenida Paulista", bairro: "Bela Vista", localidade: "São Paulo", uf: "SP" };

describe("cep", () => {
  it("formata enquanto digita e corta em 8 dígitos", () => {
    expect(formatarCep("01310")).toBe("01310");
    expect(formatarCep("013101000000")).toBe("01310-100");
    expect(digitosDoCep("01310-100")).toBe("01310100");
  });

  it("monta o endereço com o número", () => {
    expect(montarEndereco(BASE, "1578")).toBe("Avenida Paulista, 1578 - Bela Vista, São Paulo/SP - CEP 01310-100");
  });

  it("sem número ainda, vai só a rua", () => {
    expect(montarEndereco(BASE, "")).toBe("Avenida Paulista - Bela Vista, São Paulo/SP - CEP 01310-100");
  });

  it("CEP de cidade (sem rua nem bairro)", () => {
    expect(montarEndereco({ cep: "69900970", logradouro: "", bairro: "", localidade: "Rio Branco", uf: "AC" }, "")).toBe(
      "Rio Branco/AC - CEP 69900-970"
    );
  });
});
