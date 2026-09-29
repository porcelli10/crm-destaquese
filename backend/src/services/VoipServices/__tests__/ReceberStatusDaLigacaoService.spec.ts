jest.mock("../../../models/Call", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../../models/VoipIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../VoipIntegrationService", () => ({ credencialDe: jest.fn() }));
jest.mock("../provedorDeVoz", () => ({ provedor: jest.fn() }));
jest.mock("../emitirLigacao", () => ({ emitirLigacao: jest.fn() }));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ReceberStatusDaLigacaoService from "../ReceberStatusDaLigacaoService";
import Call from "../../../models/Call";
import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";

const mock = (fn: any) => fn as jest.Mock;

const ligacao = (dados: any = {}) => {
  const l: any = {
    id: 100,
    companyId: 21,
    ticketId: 42,
    userId: 7,
    externalId: "abc",
    status: "chamando",
    answeredAt: null,
    rawStatus: null,
    ...dados
  };
  l.update = jest.fn(async (v: any) => Object.assign(l, v));
  return l;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

const receber = (aviso: any) => ReceberStatusDaLigacaoService({ companyId: 21, aviso });

describe("ReceberStatusDaLigacaoService", () => {
  it("ligação desconhecida é ignorada, não erro — a loja liga por fora do CRM", async () => {
    mock(Call.findOne).mockResolvedValue(null);
    expect(await receber({ externalId: "zzz", fase: "chamando" })).toEqual({
      tratado: false,
      motivo: "ligacao_desconhecida"
    });
  });

  it("o cliente atender marca 'atendida' com o horário", async () => {
    const l = ligacao();
    mock(Call.findOne).mockResolvedValue(l);

    const r = await receber({ externalId: "abc", fase: "atendida" });

    expect(r.status).toBe("atendida");
    expect(l.answeredAt).toBeInstanceOf(Date);
  });

  it("fim depois de atendida é 'encerrada' e vira evento na conversa", async () => {
    mock(Call.findOne).mockResolvedValue(ligacao({ status: "atendida", answeredAt: new Date() }));

    const r = await receber({ externalId: "abc", fase: "fim" });

    expect(r.status).toBe("encerrada");
    expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
      expect.objectContaining({ type: "call_ended", payload: { callId: 100, atendida: true } })
    );
  });

  it("fim sem o cliente ter atendido é 'nao_atendida'", async () => {
    mock(Call.findOne).mockResolvedValue(ligacao());
    expect((await receber({ externalId: "abc", fase: "fim" })).status).toBe("nao_atendida");
  });

  it("reenvio do fim não gera segundo evento", async () => {
    mock(Call.findOne).mockResolvedValue(ligacao({ status: "encerrada" }));
    const r = await receber({ externalId: "abc", fase: "fim" });
    expect(r.motivo).toBe("status_nao_avancou");
    expect(RegistrarEventoDoTicketService).not.toHaveBeenCalled();
  });

  it("sem id que case, acha pela origem e destino recentes — e guarda o id", async () => {
    const l = ligacao({ externalId: null });
    mock(Call.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce(l);

    await receber({
      externalId: "u-1",
      origem: "5511912345678",
      destino: "5511915656962",
      fase: "chamando"
    });

    const segunda = mock(Call.findOne).mock.calls[1][0].where;
    expect(segunda.companyId).toBe(21);
    expect(segunda.origin).toBe("5511912345678");
    expect(l.externalId).toBe("u-1");
  });
});
