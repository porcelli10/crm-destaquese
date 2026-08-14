import EstadoDoHistoricoService from "../EstadoDoHistoricoService";
import { HISTORICO } from "../../../helpers/historySync";

const horasAtras = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);

const conexao = (extra: any = {}) =>
  ({
    id: 25,
    channel: "official",
    officialCoexistence: true,
    officialPhoneNumberId: "101121539558259",
    officialAccessToken: "EAA...",
    historySyncStatus: null,
    historySyncRequestedAt: null,
    createdAt: horasAtras(1),
    ...extra
  } as any);

describe("quando a tela mostra o botão", () => {
  it("janela aberta e nunca pedido", () => {
    expect(EstadoDoHistoricoService(conexao()).podePedir).toBe(true);
  });

  it("depois de uma falha, ainda dentro da janela", () => {
    /*
     * `falhou` significa que a Meta recusou a chamada — a chance única segue
     * intacta. Esconder o botão aqui deixaria a janela passar sem que ninguém
     * pudesse tentar de novo.
     */
    const e = EstadoDoHistoricoService(
      conexao({ historySyncStatus: HISTORICO.FALHOU })
    );
    expect(e.podePedir).toBe(true);
  });
});

describe("quando a tela explica em vez de oferecer o botão", () => {
  it.each([
    HISTORICO.PEDIDO,
    HISTORICO.RECEBIDO,
    HISTORICO.RECUSADO,
    HISTORICO.EXPIRADO
  ])("estado definitivo: %s", estado => {
    expect(
      EstadoDoHistoricoService(conexao({ historySyncStatus: estado })).podePedir
    ).toBe(false);
  });

  it("janela de 24h fechada", () => {
    const e = EstadoDoHistoricoService(conexao({ createdAt: horasAtras(25) }));
    expect(e.podePedir).toBe(false);
    expect(e.janelaAberta).toBe(false);
  });

  it("sem credencial não adianta oferecer", () => {
    expect(
      EstadoDoHistoricoService(conexao({ officialAccessToken: null })).podePedir
    ).toBe(false);
  });
});

describe("o bloco nem aparece", () => {
  it("conexão que não é Coexistência", () => {
    const e = EstadoDoHistoricoService(conexao({ officialCoexistence: false }));
    expect(e.aplicavel).toBe(false);
    expect(e.podePedir).toBe(false);
  });

  it("canal que não é o oficial", () => {
    expect(EstadoDoHistoricoService(conexao({ channel: "uazapi" })).aplicavel).toBe(
      false
    );
  });
});

describe("o que a tela recebe", () => {
  it("status vazio vira nao_pedido, não string vazia", () => {
    expect(EstadoDoHistoricoService(conexao()).status).toBe(
      HISTORICO.NAO_PEDIDO
    );
  });

  it("expiraEm é 24h depois da criação", () => {
    const criadaEm = horasAtras(1);
    const e = EstadoDoHistoricoService(conexao({ createdAt: criadaEm }));
    expect(new Date(e.expiraEm as string).getTime()).toBe(
      criadaEm.getTime() + 24 * 60 * 60 * 1000
    );
  });
});
