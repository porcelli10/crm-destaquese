jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import Contact from "../../../models/Contact";
import {
  aplicarTomador,
  guardarTomadorNoContato,
  preencherDoContato
} from "../tomadorDaOs";

const mock = (fn: any) => fn as jest.Mock;
beforeEach(() => jest.clearAllMocks());

describe("aplicarTomador", () => {
  it("monta o texto do endereço com os campos que já estavam gravados", () => {
    const payload: any = { addressNumber: "50" };
    aplicarTomador(payload, {
      addressStreet: "Rua A",
      addressCity: "Manaus",
      addressState: "AM"
    });
    expect(payload.address).toBe("Rua A, 50 - Manaus/AM");
  });

  it("sem campo de endereço no payload, o texto antigo não é tocado", () => {
    const payload: any = { customerName: "Ana", address: "texto livre" };
    aplicarTomador(payload, {});
    expect(payload.address).toBe("texto livre");
  });
});

describe("preencherDoContato", () => {
  const contato: any = {
    document: "529.982.247-25",
    email: "a@b.com",
    addressStreet: "Rua do Contato",
    addressNumber: "9"
  };

  it("preenche só o que está vazio", () => {
    const dados: any = { customerEmail: "digitado@x.com" };
    preencherDoContato(dados, contato);
    expect(dados).toMatchObject({
      customerDocument: "529.982.247-25",
      customerEmail: "digitado@x.com",
      addressStreet: "Rua do Contato"
    });
  });

  it("endereço digitado não é misturado com o do contato", () => {
    const dados: any = { addressStreet: "Rua Nova" };
    preencherDoContato(dados, contato);
    expect(dados.addressNumber).toBeUndefined();
  });
});

describe("guardarTomadorNoContato", () => {
  it("guarda só o que o contato não tem, e nunca sobrescreve", async () => {
    const contato: any = { email: "ja@tem.com", update: jest.fn() };
    mock(Contact.findOne).mockResolvedValue(contato);
    await guardarTomadorNoContato(5, 1, {
      customerDocument: "529.982.247-25",
      customerEmail: "outro@x.com",
      addressStreet: "Rua A",
      addressCity: "Manaus"
    });
    expect(Contact.findOne).toHaveBeenCalledWith({ where: { id: 5, companyId: 1 } });
    expect(contato.update).toHaveBeenCalledWith({
      document: "529.982.247-25",
      addressStreet: "Rua A",
      addressCity: "Manaus"
    });
  });

  it("documento inválido não vai para o contato", async () => {
    const contato: any = { update: jest.fn() };
    mock(Contact.findOne).mockResolvedValue(contato);
    await guardarTomadorNoContato(5, 1, { customerDocument: "123" });
    expect(contato.update).not.toHaveBeenCalled();
  });

  it("nunca lança", async () => {
    mock(Contact.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(guardarTomadorNoContato(5, 1, {})).resolves.toBeUndefined();
  });
});
