jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import Contact from "../../../models/Contact";
import { aplicarTomador, guardarTomadorNoContato, preencherDoContato } from "../tomadorDaOs";

const mock = (fn: any) => fn as jest.Mock;
beforeEach(() => jest.clearAllMocks());

describe("data de nascimento na O.S.", () => {
  it("dd/mm/aaaa vira YYYY-MM-DD; data impossível vira nulo", () => {
    const a: any = { customerBirthDate: "07/03/1990" };
    aplicarTomador(a);
    expect(a.customerBirthDate).toBe("1990-03-07");
    const b: any = { customerBirthDate: "1990-02-30" };
    aplicarTomador(b);
    expect(b.customerBirthDate).toBeNull();
    const c: any = { customerBirthDate: "" };
    aplicarTomador(c);
    expect(c.customerBirthDate).toBeNull();
  });

  it("campo ausente não mexe no gravado", () => {
    const a: any = { customerName: "Ana" };
    aplicarTomador(a);
    expect("customerBirthDate" in a).toBe(false);
  });

  it("o contato preenche a O.S. vazia, nunca por cima", () => {
    const vazia: any = {};
    preencherDoContato(vazia, { birthDate: "1985-12-01" } as any);
    expect(vazia.customerBirthDate).toBe("1985-12-01");
    const digitada: any = { customerBirthDate: "1990-01-01" };
    preencherDoContato(digitada, { birthDate: "1985-12-01" } as any);
    expect(digitada.customerBirthDate).toBe("1990-01-01");
  });

  it("vai para o contato só se ele não tem data", async () => {
    const semData: any = { update: jest.fn() };
    mock(Contact.findOne).mockResolvedValue(semData);
    await guardarTomadorNoContato(5, 1, { customerBirthDate: "1990-03-07" });
    expect(semData.update).toHaveBeenCalledWith({ birthDate: "1990-03-07" });

    const comData: any = { birthDate: "1980-01-01", update: jest.fn() };
    mock(Contact.findOne).mockResolvedValue(comData);
    await guardarTomadorNoContato(5, 1, { customerBirthDate: "1990-03-07" });
    expect(comData.update).not.toHaveBeenCalled();
  });
});
