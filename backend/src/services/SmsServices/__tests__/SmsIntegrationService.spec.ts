import {
  paraTela,
  salvar,
  acharProvedor,
  PROVEDORES
} from "../SmsIntegrationService";
import SmsIntegration from "../../../models/SmsIntegration";

jest.mock("../../../models/SmsIntegration");

const mockModel = SmsIntegration as jest.Mocked<typeof SmsIntegration>;

describe("paraTela — a chave NUNCA sai por API", () => {
  it("expõe hasKey e não a apiKey", () => {
    const saida = paraTela({
      provider: "comtele",
      apiKey: "SEGREDO-REAL-DO-CLIENTE",
      senderName: "LOJA",
      active: true,
      lastError: null,
      lastCheckedAt: null
    } as any);

    expect(saida).toEqual({
      provider: "comtele",
      hasKey: true,
      senderName: "LOJA",
      active: true,
      lastError: null,
      lastCheckedAt: null
    });

    // A garantia que importa: o segredo não está em lugar nenhum da resposta.
    expect(JSON.stringify(saida)).not.toContain("SEGREDO");
  });

  it("sem integração devolve nulo", () => {
    expect(paraTela(null)).toBeNull();
  });

  it("integração sem chave gravada tem hasKey falso", () => {
    expect(paraTela({ apiKey: "" } as any)?.hasKey).toBe(false);
  });
});

describe("salvar", () => {
  beforeEach(() => jest.clearAllMocks());

  /*
   * Sem isto, quem só quisesse mudar o remetente ou pausar o envio teria de
   * pedir a credencial ao cliente de novo — e o sintoma seria "parou de
   * funcionar depois que mexi no nome", o mesmo defeito que a edição do
   * Instagram já teve.
   */
  it("chave em branco MANTÉM a que está guardada", async () => {
    const existente = {
      provider: "comtele",
      apiKey: "CHAVE-ANTIGA",
      senderName: "LOJA",
      active: true,
      lastError: "erro velho",
      lastCheckedAt: new Date(),
      update: jest.fn()
    };
    mockModel.findOne = jest.fn().mockResolvedValue(existente);

    await salvar({ companyId: 21, senderName: "NOVA LOJA" });

    const patch = existente.update.mock.calls[0][0];
    expect(patch.apiKey).toBeUndefined();
    expect(patch.senderName).toBe("NOVA LOJA");
  });

  it("chave nova limpa o diagnóstico anterior", async () => {
    const existente = {
      provider: "comtele",
      apiKey: "CHAVE-ANTIGA",
      senderName: null,
      active: true,
      lastError: "credencial recusada",
      lastCheckedAt: new Date(),
      update: jest.fn()
    };
    mockModel.findOne = jest.fn().mockResolvedValue(existente);

    await salvar({ companyId: 21, apiKey: "CHAVE-NOVA" });

    const patch = existente.update.mock.calls[0][0];
    expect(patch.apiKey).toBe("CHAVE-NOVA");
    // Manter o erro velho faria a tela acusar um problema que talvez já não
    // exista.
    expect(patch.lastError).toBeNull();
  });

  it("primeira gravação SEM chave é recusada", async () => {
    mockModel.findOne = jest.fn().mockResolvedValue(null);

    const erro = await salvar({ companyId: 21 }).catch(e => e);

    expect(erro).toBeInstanceOf(Object);
    expect(String(erro.message)).toMatch(/chave de API/i);
  });

  it("provedor desconhecido é recusado", async () => {
    mockModel.findOne = jest.fn().mockResolvedValue(null);

    const erro = await salvar({
      companyId: 21,
      provider: "nao-existe",
      apiKey: "x"
    }).catch(e => e);

    expect(String(erro.message)).toMatch(/não suportado/i);
  });

  it("active falso é gravado — pausar sem apagar a chave", async () => {
    const existente = {
      provider: "comtele",
      apiKey: "K",
      senderName: null,
      active: true,
      lastError: null,
      lastCheckedAt: null,
      update: jest.fn()
    };
    mockModel.findOne = jest.fn().mockResolvedValue(existente);

    await salvar({ companyId: 21, active: false });

    expect(existente.update.mock.calls[0][0].active).toBe(false);
  });
});

describe("catálogo de provedores", () => {
  it("a Comtele está lá, com onde achar a chave", () => {
    const c = acharProvedor("comtele");
    expect(c).toBeDefined();
    // Sem esta frase o cliente abre um chamado para perguntar onde fica.
    expect(c?.ondeAchar).toBeTruthy();
    expect(c?.recarga).toBeTruthy();
  });

  it("todo provedor do catálogo tem chave, rótulo e link de recarga", () => {
    PROVEDORES.forEach(p => {
      expect(p.key).toBeTruthy();
      expect(p.label).toBeTruthy();
      expect(p.recarga).toMatch(/^https:\/\//);
    });
  });

  it("provedor fora do catálogo não existe", () => {
    expect(acharProvedor("infobip")).toBeUndefined();
  });
});
