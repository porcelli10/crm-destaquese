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
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));

import TicketTag from "../../../models/TicketTag";
import EnviarParaSuporteService from "../EnviarParaSuporteService";
import Ticket from "../../../models/Ticket";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import SuporteAoReabrirComAgenteCaladoService, {
  etiquetasCalamOAgente,
  agenteCaladoNoAtendimento,
  estadoPelasEtiquetas
} from "../SuporteAoReabrirComAgenteCaladoService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(EnviarParaSuporteService).mockResolvedValue({ tag: {}, entrou: true });
  mock(Ticket.findOne).mockResolvedValue({
    id: 77,
    uuid: "u-77",
    whatsappId: 19,
    queueId: null,
    contact: { number: "559784106428", name: "Silvio" }
  });
  // Padrão: a conexão NÃO tem webhook de agente (comportamento de antes de 12/11).
  mock(DispatchAutomationWebhook).mockResolvedValue({ despachado: false });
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
  it("IA Pausada SEM webhook de agente → manda para o Suporte", async () => {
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

describe("estadoPelasEtiquetas (régua pura, 12/11)", () => {
  it("separa coluna que trava de IA Pausada", () => {
    expect(estadoPelasEtiquetas([{ name: "Negociação", manterAgentePausado: true }])).toEqual({
      travadoPelaColuna: true,
      iaPausada: false
    });
    expect(estadoPelasEtiquetas([{ name: " IA Pausada " }])).toEqual({
      travadoPelaColuna: false,
      iaPausada: true
    });
  });
});

describe("reabertura avisa o agente (ticket.reopened, 12/11)", () => {
  it("iBtech Silvio: IA Pausada, sem coluna que trava, agente avisado → NÃO vai pro Suporte", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ tag: { name: "IA Pausada" } }]);
    mock(DispatchAutomationWebhook).mockResolvedValue({ despachado: true });

    await expect(SuporteAoReabrirComAgenteCaladoService(9, 77)).resolves.toBe(false);
    expect(DispatchAutomationWebhook).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        event: "ticket.reopened",
        number: "559784106428",
        ticketId: 77,
        ticketUuid: "u-77",
        whatsappId: 19
      }),
      19
    );
    expect(EnviarParaSuporteService).not.toHaveBeenCalled();
  });

  it("sem etiqueta nenhuma: avisa o agente mesmo assim (a tag pode ter falhado)", async () => {
    mock(TicketTag.findAll).mockResolvedValue([]);
    mock(DispatchAutomationWebhook).mockResolvedValue({ despachado: true });

    await expect(SuporteAoReabrirComAgenteCaladoService(9, 77)).resolves.toBe(false);
    expect(DispatchAutomationWebhook).toHaveBeenCalled();
  });

  it("coluna que TRAVA o agente: não avisa, vai direto pro Suporte (regra de 13/10)", async () => {
    mock(TicketTag.findAll).mockResolvedValue([{ tag: { name: "Fechado", manterAgentePausado: true } }]);

    await expect(SuporteAoReabrirComAgenteCaladoService(9, 77)).resolves.toBe(true);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
    expect(EnviarParaSuporteService).toHaveBeenCalledWith({ ticketId: 77, companyId: 9 });
  });

  it("contato sem número: não avisa e, sem IA Pausada, fica onde está", async () => {
    mock(TicketTag.findAll).mockResolvedValue([]);
    mock(Ticket.findOne).mockResolvedValue({ id: 77, contact: null });

    await expect(SuporteAoReabrirComAgenteCaladoService(9, 77)).resolves.toBe(false);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
    expect(EnviarParaSuporteService).not.toHaveBeenCalled();
  });

  it("aviso ao agente falhar NÃO rejeita", async () => {
    mock(TicketTag.findAll).mockResolvedValue([]);
    mock(DispatchAutomationWebhook).mockRejectedValue(new Error("rede"));

    await expect(SuporteAoReabrirComAgenteCaladoService(9, 77)).resolves.toBe(false);
  });
});
