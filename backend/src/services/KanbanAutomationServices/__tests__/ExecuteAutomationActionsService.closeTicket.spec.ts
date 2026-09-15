/*
 * A ação "Finalizar atendimento" da automação do Kanban (2026-09-15): o card
 * entra na coluna e o atendimento é encerrado com o motivo escolhido na
 * automação. Quem grava motivo, manda a mensagem de encerramento, tira da
 * coluna Suporte e despacha `ticket.closed` é o `UpdateTicketService` — aqui
 * é a fiação na fila de ações, e o que a gaveta de execuções recebe.
 */
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// Os imports abaixo puxam `config/auth`, que LANÇA sem JWT_SECRET. Sem os
// mocks a suíte nem CARREGA — não é um teste que falha, é o arquivo que não
// abre.
jest.mock("../../TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../IaSolutionServices/SendTemplateMessageIaSolution", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/SendTemplateMessageOfficial", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../ServiceOrderServices/CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Schedule", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));
jest.mock("../RegistrarExecucaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import RegistrarExecucaoService from "../RegistrarExecucaoService";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const registro = () => mock(RegistrarExecucaoService).mock.calls[0][0];

const ticketAberto = (extra: any = {}) => ({
  id: 42,
  contactId: 9,
  status: "open",
  companyId: EMPRESA,
  closeReason: null,
  whatsapp: { channel: "official" },
  contact: { name: "João", number: "5511987654321" },
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  // 1ª leitura: o ticket antes da ação; 2ª: relido depois de finalizar.
  mock(ShowTicketService)
    .mockResolvedValueOnce(ticketAberto())
    .mockResolvedValue(
      ticketAberto({ status: "closed", closeReason: "1 - Venda concluída" })
    );
  mock(UpdateTicketService).mockResolvedValue({
    ticket: { id: 42, status: "closed" },
    oldStatus: "open",
    oldUserId: 5
  });
});

describe("ExecuteAutomationActionsService — close_ticket", () => {
  it("finaliza pelo UpdateTicketService, com o motivo e a observação da ação", async () => {
    await ExecuteAutomationActionsService(
      [{ type: "close_ticket", closeReasonId: "7", closeNote: "Fechado pelo funil" }],
      42,
      EMPRESA,
      { automacao: "Fechado", coluna: "Fechado", automationId: 3, tagId: 250 }
    );

    expect(UpdateTicketService).toHaveBeenCalledTimes(1);
    expect(mock(UpdateTicketService).mock.calls[0][0]).toEqual({
      ticketData: {
        status: "closed",
        closeReasonId: 7,
        closeNote: "Fechado pelo funil"
      },
      ticketId: 42,
      companyId: EMPRESA,
      // Ninguém clicou: é o que faz a linha do tempo escrever "encerrado
      // automaticamente" em vez de creditar alguém, e o que faz o resolvedor
      // de motivo não EXIGIR um.
      actionUserId: null,
      actionOrigin: "system"
    });
    expect(registro().acoes).toEqual([
      { type: "close_ticket", ok: true, motivo: "motivo: 1 - Venda concluída" }
    ]);
  });

  it("sem motivo escolhido manda closeReasonId nulo, e continua sendo sucesso", async () => {
    mock(ShowTicketService)
      .mockReset()
      .mockResolvedValueOnce(ticketAberto())
      .mockResolvedValue(ticketAberto({ status: "closed" }));

    await ExecuteAutomationActionsService(
      [{ type: "close_ticket" }],
      42,
      EMPRESA,
      {}
    );

    expect(mock(UpdateTicketService).mock.calls[0][0].ticketData).toEqual({
      status: "closed",
      closeReasonId: null,
      closeNote: null
    });
    expect(registro().acoes).toEqual([{ type: "close_ticket", ok: true }]);
  });

  it("atendimento já finalizado não é tocado, e a execução diz isso", async () => {
    mock(ShowTicketService)
      .mockReset()
      .mockResolvedValue(ticketAberto({ status: "closed" }));

    await ExecuteAutomationActionsService(
      [{ type: "close_ticket", closeReasonId: 7 }],
      42,
      EMPRESA,
      {}
    );

    expect(UpdateTicketService).not.toHaveBeenCalled();
    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[0].motivo).toBe("o atendimento já estava finalizado");
  });

  /*
   * O `UpdateTicketService` engole o próprio erro e devolve `undefined`. Sem
   * conferir, um atendimento que continuou aberto seria contado como
   * finalizado — o mesmo defeito do script que relatou "3 movidos, 0 falhas".
   */
  it("retorno vazio do UpdateTicketService é FALHA, nunca sucesso", async () => {
    mock(UpdateTicketService).mockResolvedValue(undefined);

    await ExecuteAutomationActionsService(
      [{ type: "close_ticket", closeReasonId: 7 }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[0].motivo).toContain("não foi finalizado");
  });

  it("motivo apagado ou desativado vira falha com frase legível, não a chave", async () => {
    mock(UpdateTicketService).mockRejectedValueOnce(
      new AppError("ERR_CLOSE_REASON_INACTIVE")
    );

    await ExecuteAutomationActionsService(
      [{ type: "close_ticket", closeReasonId: 7 }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[0].motivo).toContain("desativado");
    expect(registro().acoes[0].motivo).not.toContain("ERR_");
  });

  /*
   * Com a avaliação ligada na conexão, o UpdateTicketService manda a pergunta
   * e retorna com o status ainda aberto; o ticket só fecha quando a nota
   * chega. Não é falha — e a gaveta precisa explicar por que não fechou.
   */
  it("avaliação pendente é sucesso com o motivo explicando a espera", async () => {
    mock(ShowTicketService)
      .mockReset()
      .mockResolvedValue(ticketAberto({ status: "open" }));
    mock(UpdateTicketService).mockResolvedValue({
      ticket: { id: 42, status: "open" },
      oldStatus: "open",
      oldUserId: 5
    });

    await ExecuteAutomationActionsService(
      [{ type: "close_ticket", closeReasonId: 7 }],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes[0].ok).toBe(true);
    expect(registro().acoes[0].motivo).toContain("avaliação");
  });

  /* Best-effort: a fila de ações não para porque a finalização falhou. */
  it("uma falha ao finalizar não derruba a ação seguinte", async () => {
    mock(UpdateTicketService).mockRejectedValueOnce(new Error("banco fora"));

    await ExecuteAutomationActionsService(
      [
        { type: "close_ticket", closeReasonId: 7 },
        { type: "add_tag", tagId: 3 }
      ],
      42,
      EMPRESA,
      {}
    );

    expect(registro().acoes[0].ok).toBe(false);
    expect(registro().acoes[1].ok).toBe(true);
  });
});
