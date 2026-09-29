jest.mock("../../../models/Call", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/VoipIntegration", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../VoipIntegrationService", () => ({
  credencialDe: jest.fn(() => ({ clientId: "t", clientSecret: "k", deviceId: "1" }))
}));
jest.mock("../provedorDeVoz", () => ({ provedor: jest.fn() }));
jest.mock("../ReceberStatusDaLigacaoService", () => ({
  aplicarAviso: jest.fn(),
  buscarGravacao: jest.fn(async () => true)
}));

import VerificarLigacoesService from "../VerificarLigacoesService";
import Call from "../../../models/Call";
import VoipIntegration from "../../../models/VoipIntegration";
import { provedor } from "../provedorDeVoz";
import { aplicarAviso, buscarGravacao } from "../ReceberStatusDaLigacaoService";

const mock = (fn: any) => fn as jest.Mock;
const agora = new Date("2026-09-29T17:40:00Z");

let resultado: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  resultado = jest.fn();
  mock(provedor).mockReturnValue({ nome: "digitalvox", resultado });
  mock(VoipIntegration.findAll).mockResolvedValue([
    { companyId: 21, provider: "digitalvox", record: true }
  ]);
});

const pendente = (minutosAtras: number) => ({
  id: 5,
  companyId: 21,
  origin: "1001",
  destination: "5511915656962",
  createdAt: new Date(agora.getTime() - minutosAtras * 60 * 1000)
});

describe("VerificarLigacoesService", () => {
  it("sem nada pendente não pergunta nada ao provedor", async () => {
    mock(Call.findAll).mockResolvedValue([]);
    const r = await VerificarLigacoesService(agora);
    expect(r.consultadas).toBe(0);
    expect(VoipIntegration.findAll).not.toHaveBeenCalled();
  });

  it("registro achado encerra com o resultado e procura a gravação", async () => {
    const l = pendente(2);
    mock(Call.findAll).mockResolvedValueOnce([l]).mockResolvedValueOnce([]);
    resultado.mockResolvedValue({ atendida: true, durationSec: 95, cost: 0.3 });

    const r = await VerificarLigacoesService(agora);

    expect(r.encerradas).toBe(1);
    expect(aplicarAviso).toHaveBeenCalledWith(l, {
      fase: "fim",
      atendida: true,
      durationSec: 95,
      cost: 0.3
    });
    expect(buscarGravacao).toHaveBeenCalledWith(l);
  });

  it("sem registro e ainda recente, espera (a conversa pode estar durando)", async () => {
    mock(Call.findAll).mockResolvedValueOnce([pendente(5)]).mockResolvedValueOnce([]);
    resultado.mockResolvedValue(null);

    await VerificarLigacoesService(agora);
    expect(aplicarAviso).not.toHaveBeenCalled();
  });

  it("sem registro depois de 30 min vira não atendida, com o motivo", async () => {
    mock(Call.findAll).mockResolvedValueOnce([pendente(31)]).mockResolvedValueOnce([]);
    resultado.mockResolvedValue(null);

    const r = await VerificarLigacoesService(agora);
    expect(r.semRegistro).toBe(1);
    expect(mock(aplicarAviso).mock.calls[0][1]).toMatchObject({
      fase: "fim",
      atendida: false
    });
  });

  it("provedor fora do ar não derruba a rodada", async () => {
    mock(Call.findAll).mockResolvedValueOnce([pendente(2)]).mockResolvedValueOnce([]);
    resultado.mockRejectedValue(new Error("timeout"));

    const r = await VerificarLigacoesService(agora);
    expect(r.falhas).toBe(1);
  });
});
