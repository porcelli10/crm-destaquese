/*
 * O agente de IA espelha o nome que o cliente disse no campo Nome do CONTATO.
 *
 * O que importa aqui é a TRAVA: gravar só quando o contato ainda não tem nome
 * de gente (vazio ou o próprio número, com/sem o 9º dígito). Errar para o lado
 * de gravar demais apaga um nome que a atendente corrigiu à mão; errar para o
 * lado de não gravar devolve o defeito original — contato eternamente com o
 * número no lugar do nome (caso Tupã 26/08: 87% dos leads sem nome).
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

  it("NÃO sobrescreve nome de gente — a palavra da atendente fica", async () => {
    const c = contato("Marcos da MarcosCell");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Outro Nome"
    });
    expect(c.update).not.toHaveBeenCalled();
    expect(r.atualizado).toBe(false);
    expect(r.name).toBe("Marcos da MarcosCell");
  });

  it("um número DIFERENTE do contato no campo nome também não é sobrescrito", async () => {
    // Nome numérico que não é o número do contato: alguém digitou de propósito
    // (ex.: código de cliente). Não é "sem nome" — fica.
    const c = contato("12345", "5519991667537");
    findContact.mockResolvedValue(c);
    const r = await SetContactNameFromAgentService({
      whatsappId: 1,
      number: "5519991667537",
      name: "Marcos"
    });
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
