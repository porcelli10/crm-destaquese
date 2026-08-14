jest.mock("../whatsappOfficialApi", () => ({
  __esModule: true,
  requestSmbAppData: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

import PedirDadosDoAppService from "../PedirDadosDoAppService";
import { requestSmbAppData } from "../whatsappOfficialApi";
import { HISTORICO } from "../../../helpers/historySync";

const mock = (fn: any) => fn as jest.Mock;

const horasAtras = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);

const conexao = (extra: any = {}) =>
  ({
    id: 25,
    channel: "official",
    officialCoexistence: true,
    officialPhoneNumberId: "101121539558259",
    officialAccessToken: "EAA...",
    historySyncStatus: null,
    createdAt: horasAtras(1),
    update: jest.fn(),
    ...extra
  } as any);

const tipos = () => mock(requestSmbAppData).mock.calls.map(c => c[1]);

beforeEach(() => {
  jest.clearAllMocks();
  mock(requestSmbAppData).mockResolvedValue(undefined);
});

describe("a ordem importa", () => {
  it("pede os CONTATOS antes do histórico", async () => {
    /*
     * O `thread.id` do histórico é só um telefone, sem nome. Invertendo a
     * ordem, seis meses de conversa entram com o número no lugar do nome — e
     * não há segunda chance para corrigir.
     */
    await PedirDadosDoAppService(conexao());

    expect(tipos()).toEqual(["smb_app_state_sync", "history"]);
  });

  it("falha nos contatos não impede o histórico", async () => {
    mock(requestSmbAppData)
      .mockRejectedValueOnce(new Error("400"))
      .mockResolvedValue(undefined);

    await PedirDadosDoAppService(conexao());

    expect(tipos()).toEqual(["smb_app_state_sync", "history"]);
  });
});

describe("quando NÃO pedir", () => {
  it("conexão que não é Coexistência", async () => {
    await PedirDadosDoAppService(conexao({ officialCoexistence: false }));
    expect(mock(requestSmbAppData)).not.toHaveBeenCalled();
  });

  it("canal que não é o oficial", async () => {
    await PedirDadosDoAppService(conexao({ channel: "uazapi" }));
    expect(mock(requestSmbAppData)).not.toHaveBeenCalled();
  });

  it("sem credencial", async () => {
    await PedirDadosDoAppService(conexao({ officialAccessToken: null }));
    expect(mock(requestSmbAppData)).not.toHaveBeenCalled();
  });

  it("janela de 24h fechada — marca expirado em vez de gastar a chance", async () => {
    const w = conexao({ createdAt: horasAtras(25) });

    await PedirDadosDoAppService(w);

    expect(mock(requestSmbAppData)).not.toHaveBeenCalled();
    expect(w.update).toHaveBeenCalledWith({
      historySyncStatus: HISTORICO.EXPIRADO
    });
  });

  it.each([
    HISTORICO.PEDIDO,
    HISTORICO.RECEBIDO,
    HISTORICO.RECUSADO,
    HISTORICO.EXPIRADO
  ])("estado definitivo %s não pede de novo", async estado => {
    await PedirDadosDoAppService(conexao({ historySyncStatus: estado }));
    expect(mock(requestSmbAppData)).not.toHaveBeenCalled();
  });
});

describe("falha transitória NÃO tranca a porta", () => {
  it("depois de falhar, uma nova tentativa dentro da janela é permitida", async () => {
    /*
     * `falhou` significa que a Meta RECUSOU a chamada (400, rede, token sem
     * escopo): o pedido nunca foi aceito, então a chance única continua
     * intacta. Tratá-lo como definitivo deixaria a janela de 24h passar sem
     * que ninguém pudesse tentar de novo — foi o que aconteceu com a conexão
     * 25 em 2026-08-14.
     */
    await PedirDadosDoAppService(conexao({ historySyncStatus: HISTORICO.FALHOU }));

    expect(tipos()).toEqual(["smb_app_state_sync", "history"]);
  });

  it("o pedido do histórico que falha marca falhou, não pedido", async () => {
    const w = conexao();
    mock(requestSmbAppData)
      .mockResolvedValueOnce(undefined) // contatos ok
      .mockRejectedValueOnce(new Error("400")); // histórico falha

    await PedirDadosDoAppService(w);

    expect(w.update).toHaveBeenCalledWith({
      historySyncStatus: HISTORICO.FALHOU
    });
  });

  it("sucesso marca pedido e carimba a data", async () => {
    const w = conexao();

    await PedirDadosDoAppService(w);

    const gravado = w.update.mock.calls[0][0];
    expect(gravado.historySyncStatus).toBe(HISTORICO.PEDIDO);
    expect(gravado.historySyncRequestedAt).toBeInstanceOf(Date);
  });
});
