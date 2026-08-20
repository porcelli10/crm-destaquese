/*
 * O agente gravando na ficha — e a TRAVA.
 *
 * A promessa desta feature é uma só: o que uma pessoa digitou no CRM o agente
 * não altera. Ela não é uma instrução no prompt (que o modelo desobedece) nem
 * um `if` sobre um valor lido antes; é uma condição no `WHERE`. É isso que os
 * testes daqui conferem — inclusive olhando o `where` passado ao driver, e não
 * só o resultado: um `update` sem `pinned: false` passaria por qualquer teste
 * que só olhasse o retorno com o mock devolvendo sucesso.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/ContactAgentField", () => ({
  __esModule: true,
  default: { findOrCreate: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../ListaDeCamposService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../ShowFichaService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));

import SetContactAgentFieldsService from "../SetContactAgentFieldsService";
import Whatsapp from "../../../models/Whatsapp";
import ContactAgentField from "../../../models/ContactAgentField";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import ListaDeCamposService from "../ListaDeCamposService";
import ShowFichaService from "../ShowFichaService";
import { getIO } from "../../../libs/socket";

const acharConexao = (Whatsapp as any).findByPk as jest.Mock;
const acharContato = FindContactByNumber as unknown as jest.Mock;
const findOrCreate = (ContactAgentField as any).findOrCreate as jest.Mock;
const update = (ContactAgentField as any).update as jest.Mock;
const lerLista = ListaDeCamposService as unknown as jest.Mock;
const verFicha = ShowFichaService as unknown as jest.Mock;
const io = getIO as unknown as jest.Mock;

const emitir = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  acharConexao.mockResolvedValue({ id: 3, companyId: 9 });
  acharContato.mockResolvedValue({ id: 55, companyId: 9, number: "5592988887777" });
  lerLista.mockResolvedValue(["Nome", "Endereço", "Forma de pagamento"]);
  verFicha.mockResolvedValue({ campos: [], lista: [] });
  io.mockReturnValue({ to: () => ({ emit: emitir }) });
});

describe("SetContactAgentFieldsService", () => {
  it("cria o campo que ainda não existe", async () => {
    findOrCreate.mockResolvedValue([{ id: 1, pinned: false }, true]);

    const r = await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { Endereço: "Rua X, 20" }
    });

    expect(r.gravados).toEqual(["Endereço"]);
    expect(r.travados).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it("o UPDATE do agente carrega `pinned: false` no where", async () => {
    findOrCreate.mockResolvedValue([{ id: 1, pinned: false }, false]);
    update.mockResolvedValue([1]);

    await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { Endereço: "Rua Y" }
    });

    expect(update).toHaveBeenCalledWith(
      { value: "Rua Y" },
      { where: { id: 1, pinned: false } }
    );
  });

  it("campo fixado pela equipe NÃO é sobrescrito", async () => {
    // Zero linhas afetadas é a trava agindo: alguém fixou, e o agente desiste.
    findOrCreate.mockResolvedValue([{ id: 1, pinned: true }, false]);
    update.mockResolvedValue([0]);

    const r = await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { Endereço: "endereço errado que o modelo inventou" }
    });

    expect(r.gravados).toEqual([]);
    expect(r.travados).toEqual(["Endereço"]);
  });

  it("campo fora da lista da empresa é ignorado, não criado", async () => {
    const r = await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { "Signo do cliente": "áries" }
    });

    expect(findOrCreate).not.toHaveBeenCalled();
    expect(r.ignorados).toEqual(["Signo do cliente"]);
  });

  it("acha o contato pelo helper do 9º dígito, nunca por número cru", async () => {
    findOrCreate.mockResolvedValue([{ id: 1, pinned: false }, true]);

    await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "559233008264",
      fields: { Nome: "Marcos" }
    });

    expect(acharContato).toHaveBeenCalledWith("559233008264", 9);
  });

  it("a empresa vem da CONEXÃO, e a ficha volta inteira", async () => {
    findOrCreate.mockResolvedValue([{ id: 1, pinned: false }, true]);
    verFicha.mockResolvedValue({
      campos: [{ name: "Endereço", value: "Rua X", pinned: true }],
      lista: []
    });

    const r = await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { Nome: "Marcos" }
    });

    // É assim que o agente descobre o que a equipe fixou sem uma 2ª chamada.
    expect(r.ficha).toEqual([{ name: "Endereço", value: "Rua X", pinned: true }]);
    expect(verFicha).toHaveBeenCalledWith(55, 9);
  });

  it("socket indisponível (script CLI) não derruba a gravação", async () => {
    findOrCreate.mockResolvedValue([{ id: 1, pinned: false }, true]);
    io.mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    const r = await SetContactAgentFieldsService({
      whatsappId: 3,
      number: "5592988887777",
      fields: { Nome: "Marcos" }
    });

    expect(r.gravados).toEqual(["Nome"]);
  });

  it("conexão inexistente é recusada", async () => {
    acharConexao.mockResolvedValue(null);
    const erro = await SetContactAgentFieldsService({
      whatsappId: 999,
      number: "5592988887777",
      fields: { Nome: "x" }
    }).catch(e => e);
    expect(erro.statusCode).toBe(404);
  });
});
