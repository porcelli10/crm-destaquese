/*
 * O agente de IA espelha o e-mail que o cliente deu ao agendar no campo E-mail
 * do CONTATO — é de lá que o envio de conversão à Meta (modo CRM) e os públicos
 * leem o e-mail.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) }))
}));

import SetContactEmailFromAgentService from "../SetContactEmailFromAgentService";
import Whatsapp from "../../../models/Whatsapp";
import FindContactByNumber from "../../../helpers/FindContactByNumber";

const findWhats = Whatsapp.findByPk as unknown as jest.Mock;
const findContact = FindContactByNumber as unknown as jest.Mock;

const contato = (email: string | null) => ({
  id: 7,
  email,
  number: "5519991667537",
  update: jest.fn(async () => {})
});

const chamar = (email: string) =>
  SetContactEmailFromAgentService({ whatsappId: 1, number: "5519991667537", email });

describe("SetContactEmailFromAgentService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findWhats.mockResolvedValue({ id: 1, companyId: 9 });
  });

  it("grava o e-mail limpo (minúsculo, sem espaço) quando o contato não tem", async () => {
    const c = contato("");
    findContact.mockResolvedValue(c);
    const r = await chamar("  Ana.Lima@Gmail.com ");
    expect(c.update).toHaveBeenCalledWith({ email: "ana.lima@gmail.com" });
    expect(r).toMatchObject({ atualizado: true, email: "ana.lima@gmail.com" });
  });

  it("o e-mail que o cliente disse vence o que estava no campo", async () => {
    const c = contato("antigo@exemplo.com");
    findContact.mockResolvedValue(c);
    const r = await chamar("novo@exemplo.com");
    expect(c.update).toHaveBeenCalledWith({ email: "novo@exemplo.com" });
    expect(r.atualizado).toBe(true);
  });

  it("não regrava o mesmo e-mail", async () => {
    const c = contato("Ana@Exemplo.com");
    findContact.mockResolvedValue(c);
    const r = await chamar("ana@exemplo.com");
    expect(c.update).not.toHaveBeenCalled();
    expect(r.atualizado).toBe(false);
  });

  it("recusa o que não parece e-mail, sem tocar no contato", async () => {
    const c = contato("");
    findContact.mockResolvedValue(c);
    await expect(chamar("não tenho")).rejects.toMatchObject({ statusCode: 400 });
    expect(c.update).not.toHaveBeenCalled();
  });

  it("404 quando o contato não existe", async () => {
    findContact.mockResolvedValue(null);
    await expect(chamar("ana@exemplo.com")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("404 quando a conexão não existe", async () => {
    findWhats.mockResolvedValue(null);
    await expect(chamar("ana@exemplo.com")).rejects.toMatchObject({ statusCode: 404 });
  });
});
