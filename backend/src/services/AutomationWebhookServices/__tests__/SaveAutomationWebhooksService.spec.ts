import SaveAutomationWebhooksService from "../SaveAutomationWebhooksService";
import AutomationWebhook from "../../../models/AutomationWebhook";
import Whatsapp from "../../../models/Whatsapp";
import sequelize from "../../../database";
import ListAutomationWebhooksService from "../ListAutomationWebhooksService";

jest.mock("../../../models/AutomationWebhook", () => ({
  destroy: jest.fn(),
  bulkCreate: jest.fn()
}));
jest.mock("../../../models/Whatsapp", () => ({ findAll: jest.fn() }));
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (cb: any) => cb("T")) }
}));
jest.mock("../ListAutomationWebhooksService", () => ({
  __esModule: true,
  default: jest.fn(async () => []),
  webhooksParaAConexao: jest.fn()
}));

const destroy = AutomationWebhook.destroy as unknown as jest.Mock;
const bulkCreate = AutomationWebhook.bulkCreate as unknown as jest.Mock;
const conexoes = Whatsapp.findAll as unknown as jest.Mock;
const listar = ListAutomationWebhooksService as unknown as jest.Mock;

const URL_A = "https://agente.vercel.app/api/crm/ritech-varejo/evento?secret=a";
const URL_B = "https://agente.vercel.app/api/crm/ritech/evento?secret=a";

// A empresa 21 tem as conexões 33 e 34; a 99 é de outro cliente.
beforeEach(() => {
  jest.clearAllMocks();
  conexoes.mockResolvedValue([{ id: 33 }, { id: 34 }]);
  listar.mockResolvedValue([]);
  (sequelize as any).transaction.mockImplementation(async (cb: any) => cb("T"));
});

const salvar = (linhas: any[]) => SaveAutomationWebhooksService(21, linhas);

describe("SaveAutomationWebhooksService", () => {
  it("grava uma linha por conexão", async () => {
    await salvar([
      { url: URL_A, whatsappId: 33 },
      { url: URL_B, whatsappId: 34 }
    ]);

    expect(bulkCreate).toHaveBeenCalledWith(
      [
        { companyId: 21, whatsappId: 33, url: URL_A },
        { companyId: 21, whatsappId: 34, url: URL_B }
      ],
      expect.anything()
    );
  });

  it("whatsappId vazio vira NULO — vale para todas as conexões", async () => {
    await salvar([
      { url: URL_A, whatsappId: "" },
      { url: URL_B, whatsappId: null }
    ]);

    const gravadas = bulkCreate.mock.calls[0][0];
    expect(gravadas.map((g: any) => g.whatsappId)).toEqual([null, null]);
  });

  it("substitui a lista inteira: apaga antes de gravar", async () => {
    await salvar([{ url: URL_A, whatsappId: null }]);
    expect(destroy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 21 } })
    );
  });

  it("lista vazia apaga tudo e NÃO chama bulkCreate", async () => {
    await salvar([]);
    expect(destroy).toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  });

  it("recusa conexão que não é da empresa — id solto vazaria evento entre clientes", async () => {
    const erro = await salvar([{ url: URL_A, whatsappId: 99 }]).catch(e => e);
    expect(erro.message).toMatch(/não é desta empresa/);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("recusa o que não é http(s)", async () => {
    const erro = await salvar([{ url: "agente.vercel.app/api" }]).catch(e => e);
    expect(erro.message).toMatch(/endereço válido/);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("recusa o mesmo endereço duas vezes na MESMA conexão", async () => {
    const erro = await salvar([
      { url: URL_A, whatsappId: 33 },
      { url: URL_A, whatsappId: 33 }
    ]).catch(e => e);
    expect(erro.message).toMatch(/já está na lista/);
  });

  it("o MESMO endereço em conexões diferentes é legítimo", async () => {
    await salvar([
      { url: URL_A, whatsappId: 33 },
      { url: URL_A, whatsappId: 34 }
    ]);
    expect(bulkCreate).toHaveBeenCalled();
  });

  it("recusa acima do teto", async () => {
    const muitas = Array.from({ length: 6 }, (_, i) => ({
      url: `https://destino-${i}.com/hook`,
      whatsappId: null
    }));
    const erro = await salvar(muitas).catch(e => e);
    expect(erro.message).toMatch(/No máximo/);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("nada é validado depois de apagar: a validação toda vem ANTES", async () => {
    // A segunda linha é inválida. Se a validação fosse durante a gravação, a
    // empresa ficaria sem webhook nenhum por causa de um erro de digitação.
    await salvar([{ url: URL_A }, { url: "nao-e-url" }]).catch(e => e);
    expect(destroy).not.toHaveBeenCalled();
    expect(bulkCreate).not.toHaveBeenCalled();
  });
});
