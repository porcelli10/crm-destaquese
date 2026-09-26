/*
 * O agente de IA espelha o nome que o cliente disse no campo Nome do CONTATO.
 *
 * 26/09: a TRAVA saiu (decisão do Fábio). O nome que o cliente DISSE na
 * conversa vence qualquer nome no campo — vazio, número, nome de perfil do
 * WhatsApp (nome de LOJA, caso "Lojas Line Cell") e nome posto à mão. O único
 * no-op é reenviar o nome idêntico ao que já está lá.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => {
  const real = jest.requireActual("../../../helpers/numeroBrasileiro");
  return {
    __esModule: true,
    default: jest.fn(),
    brazilianNumberVariants: real.brazilianNumberVariants
  };
});
jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) }))
}));

import SetContactNameFromAgentService from "../SetContactNameFromAgentService";
import Whatsapp from "../../../models/Whatsapp";
import FindContactByNumber from "../../../helpers/FindContactByNumber";

const findWhats = Whatsapp.findByPk as unknown as jest.Mock;
const findContact = FindContactByNumber as unknown as jest.Mock;

const contato = (name: string, number = "5519991667537") => ({
  id: 7,
  name,
  number,
  update: jest.fn(async () => {})
});

describe("SetContactNameFromAgentService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findWhats.mockResolvedValue({ id: 1, companyId: 9 });
  });

  it("grava quando o nome atual é o próprio número (contato sem nome de gente)", async () => {
    const c = contato("5519991667537");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Marcos"
    });
    expect(c.update).toHaveBeenCalledWith({ name: "Marcos" });
    expect(r.atualizado).toBe(true);
  });

  it("grava quando o nome atual é a variante sem o 9º dígito", async () => {
    const c = contato("551999166753".replace(/^5519/, "5519") /* 12 díg. */, "5519991667537");
    c.name = "551991667537"; // sem o 9
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Marcos"
    });
    expect(r.atualizado).toBe(true);
  });

  it("grava quando o nome está vazio", async () => {
    const c = contato("");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Marcos"
    });
    expect(r.atualizado).toBe(true);
  });

  it("sobrescreve nome posto à mão — o nome dito na conversa vence", async () => {
    const c = contato("Marcos da MarcosCell");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Outro Nome"
    });
    expect(c.update).toHaveBeenCalledWith({ name: "Outro Nome" });
    expect(r.atualizado).toBe(true);
  });

  it("sobrescreve nome de PERFIL do WhatsApp (nome de loja)", async () => {
    // Caso que motivou a mudança: lead 5511940168813 disse "Sou Samuel" e o
    // card continuava "Lojas Line Cell".
    const c = contato("Lojas Line Cell");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Samuel"
    });
    expect(c.update).toHaveBeenCalledWith({ name: "Samuel" });
    expect(r.atualizado).toBe(true);
  });

  it("nome idêntico ao que já está lá é no-op (sem UPDATE, sem socket)", async () => {
    const c = contato("Samuel");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "  Samuel  "
    });
    expect(c.update).not.toHaveBeenCalled();
    expect(r.atualizado).toBe(false);
  });

  it("contato inexistente é 404, não criação", async () => {
    findContact.mockResolvedValue(null);
    await expect(
      SetContactNameFromAgentService({
        whatsappId: 1,
        number: "5519999999999",
        name: "Marcos"
      })
    ).rejects.toMatchObject({ message: "Contato não encontrado", statusCode: 404 });
  });

  it("nome vazio é 400", async () => {
    findContact.mockResolvedValue(contato("5519991667537"));
    await expect(
      SetContactNameFromAgentService({
        whatsappId: 1,
        number: "5519991667537",
        name: "   "
      })
    ).rejects.toMatchObject({ message: "Informe o nome em 'name'", statusCode: 400 });
  });
});
