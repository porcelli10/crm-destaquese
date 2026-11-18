jest.mock("../uazapiApi", () => ({}));
jest.mock("../../../models/Message", () => ({}));
jest.mock("../../../models/Ticket", () => ({}));
jest.mock("../../../models/Whatsapp", () => ({}));
import { textoEditado } from "../ApagarOuEditarMensagemUazapi";

describe("texto editado na uazapi", () => {
  it("recoloca a assinatura do painel que o campo não mostra", () => {
    expect(textoEditado("*Ana:*\nBoa tarde", "Boa noite")).toBe("*Ana:*\nBoa noite");
  });
  it("não duplica quando a pessoa manteve a assinatura", () => {
    expect(textoEditado("*Ana:*\nBoa tarde", "*Ana:*\nBoa noite")).toBe("*Ana:*\nBoa noite");
  });
  it("mensagem sem assinatura fica como foi escrita", () => {
    expect(textoEditado("Boa tarde", "  Boa noite ")).toBe("Boa noite");
  });
});
