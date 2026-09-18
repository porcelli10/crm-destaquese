jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ContatoDaOsPeloTelefoneService from "../ContatoDaOsPeloTelefoneService";
import FindContactByNumber from "../../../helpers/FindContactByNumber";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 1;

beforeEach(() => {
  jest.clearAllMocks();
  mock(FindContactByNumber).mockResolvedValue(null);
});

describe("ContatoDaOsPeloTelefoneService", () => {
  /*
   * O caso real que motivou: a O.S. 116 da Empresa 1 nasceu com `11915656962`
   * e sem contato, com o `5511915656962` (carlos, id 1515) existindo.
   */
  it("acha o contato pelo telefone SEM o 55, tolerante ao 9º dígito", async () => {
    mock(FindContactByNumber).mockResolvedValue({ id: 1515 });

    const id = await ContatoDaOsPeloTelefoneService("11915656962", EMPRESA);

    expect(id).toBe(1515);
    expect(FindContactByNumber).toHaveBeenCalledWith("5511915656962", EMPRESA);
  });

  it("aceita máscara e o 55 já presente", async () => {
    mock(FindContactByNumber).mockResolvedValue({ id: 7 });

    await ContatoDaOsPeloTelefoneService("(83) 9 9925-6734", EMPRESA);
    expect(FindContactByNumber).toHaveBeenLastCalledWith("5583999256734", EMPRESA);

    await ContatoDaOsPeloTelefoneService("5583999256734", EMPRESA);
    expect(FindContactByNumber).toHaveBeenLastCalledWith("5583999256734", EMPRESA);
  });

  // Sem DDD não há como saber de quem é: adivinhar amarraria a O.S. de um
  // cliente a um estranho. Nem consulta.
  it("telefone sem DDD não é procurado", async () => {
    const id = await ContatoDaOsPeloTelefoneService("994013297", EMPRESA);

    expect(id).toBeNull();
    expect(FindContactByNumber).not.toHaveBeenCalled();
  });

  it("sem telefone devolve null sem consultar", async () => {
    expect(await ContatoDaOsPeloTelefoneService("", EMPRESA)).toBeNull();
    expect(await ContatoDaOsPeloTelefoneService(null, EMPRESA)).toBeNull();
    expect(FindContactByNumber).not.toHaveBeenCalled();
  });

  it("contato inexistente devolve null — NUNCA cria", async () => {
    const id = await ContatoDaOsPeloTelefoneService("11915656962", EMPRESA);

    expect(id).toBeNull();
  });

  // É um vínculo a mais, não uma condição para gravar a O.S.
  it("falha na consulta não lança", async () => {
    mock(FindContactByNumber).mockRejectedValue(new Error("banco fora"));

    await expect(
      ContatoDaOsPeloTelefoneService("11915656962", EMPRESA)
    ).resolves.toBeNull();
  });
});
