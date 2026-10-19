/*
 * O relatório da campanha conta no BANCO e nunca carrega a lista. O que se
 * protege: a empresa na busca e a conta de esperados por canal — a mesma que
 * decide se a campanha virou FINALIZADA.
 */
const findOne = jest.fn();
const countItens = jest.fn();
const countEnvios = jest.fn();

jest.mock("../../../models/Campaign", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => findOne(...a) }
}));
jest.mock("../../../models/ContactListItem", () => ({
  __esModule: true,
  default: { count: (...a: any[]) => countItens(...a) }
}));
jest.mock("../../../models/CampaignShipping", () => ({
  __esModule: true,
  default: { count: (...a: any[]) => countEnvios(...a) }
}));
jest.mock("../../../models/ContactList", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/CampaignChannel", () => ({ __esModule: true, default: {} }));

import RelatorioDaCampanhaService, {
  contarEnviosEsperados
} from "../RelatorioDaCampanhaService";

beforeEach(() => jest.clearAllMocks());

describe("RelatorioDaCampanhaService", () => {
  it("procura a campanha DENTRO da empresa", async () => {
    findOne.mockResolvedValue(null);
    await expect(RelatorioDaCampanhaService(9, 79)).rejects.toMatchObject({
      statusCode: 404
    });
    expect(findOne.mock.calls[0][0].where).toEqual({ id: 9, companyId: 79 });
  });

  it("não inclui a lista de contatos nem os envios", async () => {
    findOne.mockResolvedValue({ id: 9, contactListId: 5, channels: [{ channel: "whatsapp" }] });
    countItens.mockResolvedValue(10780);
    countEnvios.mockResolvedValueOnce(3).mockResolvedValueOnce(1);

    const r = await RelatorioDaCampanhaService(9, 79);

    const includes = findOne.mock.calls[0][0].include.map((i: any) => i.as);
    expect(includes).toEqual(["contactList", "whatsapp", "channels"]);
    expect(findOne.mock.calls[0][0].include[0].attributes).toEqual(["id", "name"]);
    expect(r).toMatchObject({ esperados: 10780, entregues: 3, falhas: 1 });
  });

  it("conta por canal: e-mail pela coluna email, o resto pelo telefone", async () => {
    countItens.mockResolvedValueOnce(100).mockResolvedValueOnce(7);
    const n = await contarEnviosEsperados({
      contactListId: 5,
      channels: [{ channel: "whatsapp" }, { channel: "email" }]
    });
    expect(n).toBe(107);
    const colunas = countItens.mock.calls.map(c =>
      Object.keys(c[0].where[Object.getOwnPropertySymbols(c[0].where)[0]][0])[0]
    );
    expect(colunas).toEqual(["number", "email"]);
  });

  it("sem lista, zero — e não consulta", async () => {
    expect(await contarEnviosEsperados({ contactListId: null })).toBe(0);
    expect(countItens).not.toHaveBeenCalled();
  });

  it("campanha antiga sem canais gravados vale um canal só", async () => {
    countItens.mockResolvedValue(4);
    expect(await contarEnviosEsperados({ contactListId: 5, channels: [] })).toBe(4);
    expect(countItens).toHaveBeenCalledTimes(1);
  });
});
