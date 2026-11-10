/*
 * Cliente volta a escrever num atendimento FECHADO com o agente de IA calado:
 * o atendimento reabre no Suporte, não na FixIA (onde ninguém responderia).
 *
 * Caso RC Tech 09–10/11 (5511999524042): card em "Orçamento enviado" (coluna
 * que pausa o agente), ticket finalizado, cliente escreveu 22 h sem resposta.
 */
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import TicketTag from "../../../models/TicketTag";
import EnviarParaSuporteService from "../EnviarParaSuporteService";
import SuporteAoReabrirComAgenteCaladoService, {
  etiquetasCalamOAgente,
  agenteCaladoNoAtendimento
} from "../SuporteAoReabrirComAgenteCaladoService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(EnviarParaSuporteService).mockResolvedValue({ tag: {}, entrou: true });
});

describe("etiquetasCalamOAgente (régua pura)", () => {
  it("'IA Pausada' cala, em qualquer caixa e com espaço sobrando", () => {
    expect(etiquetasCalamOAgente([{ name: "IA Pausada" }])).toBe(true);
    expect(etiquetasCalamOAgente([{ name: "  ia pausada " }])).toBe(true);
  });

  it("coluna ou etiqueta com manterAgentePausado cala", () => {
    expect(
      etiquetasCalamOAgente([{ name: "Negociação", manterAgentePausado: true }])
    ).toBe(true);
  });

  it("'IA Liberada', Suporte e etiquetas comuns NÃO calam", () => {
    expect(
      etiquetasCalamOAgente([
        { name: "IA Liberada" },
        { name: "Suporte" },
        { name: "Orçamento enviado", manterAgentePausado: false }
      ])
    ).toBe(false);
    expect(etiquetasCalamOAgente([])).toBe(false);
  });
});

describe("agenteCaladoNoAtendimento", () => {
  it("lê as etiquetas pelo alias `tag` do TicketTag", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ tag: { name: "IA Pausada" } }]);
    await expect(agenteCaladoNoAtendimento(52, 77)).resolves.toBe(true);
  });

  it("sem etiqueta que cale → não", async () => {
    mock(TicketTag.findAll).mockResolvedValue([]);
    await expect(agenteCaladoNoAtendimento(52, 77)).resolves.toBe(false);
  });

  it("falha de banco → NÃO (nunca lança)", async () => {
    mock(TicketTag.findAll).mockRejectedValue(new Error("timeout"));
    await expect(agenteCaladoNoAtendimento(52, 77)).resolves.toBe(false);
  });
});

describe("SuporteAoReabrirComAgenteCaladoService", () => {
  it("agente calado → manda para o Suporte", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ tag: { name: "IA Pausada" } }]);

    await expect(SuporteAoReabrirComAgenteCaladoService(52, 77)).resolves.toBe(true);
    expect(EnviarParaSuporteService).toHaveBeenCalledWith({ ticketId: 77, companyId: 52 });
  });

  it("agente falando → fica na FixIA (não chama o Suporte)", async () => {
    mock(TicketTag.findAll).mockResolvedValue([]);

    await expect(SuporteAoReabrirComAgenteCaladoService(52, 77)).resolves.toBe(false);
    expect(EnviarParaSuporteService).not.toHaveBeenCalled();
  });

  it("o Suporte falhar NÃO rejeita (está no caminho de toda mensagem recebida)", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ tag: { name: "IA Pausada" } }]);
    mock(EnviarParaSuporteService).mockRejectedValue(new Error("ERR_NO_TICKET_FOUND"));

    await expect(SuporteAoReabrirComAgenteCaladoService(52, 77)).resolves.toBe(false);
  });
});
