/*
 * A ação "Enviar SMS" da automação do Kanban.
 *
 * Ela é diferente de toda outra ação daqui: CUSTA DINHEIRO por execução, e
 * quem paga é o cliente, na conta dele no provedor. Medido em 26/08/2026: 284
 * cards entram em alguma coluna por dia.
 *
 * O que estes testes protegem é o gasto silencioso — o caso em que o SMS sai,
 * é cobrado, e não chega a lugar nenhum porque o "número" nunca foi um
 * telefone.
 */
// A acao create_service_order puxa CreateServiceOrderService, cujos imports
// arrastam config/auth — que LANCA sem JWT_SECRET. Sem este mock a suite nem
// CARREGA.
jest.mock("../../ServiceOrderServices/CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ criada: true, serviceOrderId: 1, numero: 1 }))
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// A acao move_column passou a usar a implementacao unica de trocar de coluna, e
// ela puxa `config/auth`, que LANCA sem JWT_SECRET. Sem este mock a suite nem
// CARREGA — nao e um teste que falha, e o arquivo que nao abre.
jest.mock("../../TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
/*
 * Mockado pelo mesmo motivo dos outros: ele fala com o socket, e o socket puxa
 * a configuracao de JWT, que nao existe no ambiente de teste. Sem isto a suite
 * inteira nao CARREGA — nao e um teste que falha, e o arquivo que nao abre.
 */
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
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
jest.mock("../../SmsServices/SendSmsService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ ok: true, segmentos: 1, idExterno: "x1" }))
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

import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import SendSmsService from "../../SmsServices/SendSmsService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

const ticketCom = (number: string) => ({
  id: 42,
  status: "open",
  companyId: EMPRESA,
  update: jest.fn(),
  whatsapp: { channel: "official" },
  contact: { name: "João", number }
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(SendSmsService).mockResolvedValue({
    ok: true,
    segmentos: 1,
    idExterno: "x1"
  });
});

describe("ExecuteAutomationActionsService — sms", () => {
  it("envia para o telefone do contato, com o texto renderizado", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketCom("5511999998888"));

    await ExecuteAutomationActionsService(
      [{ type: "sms", body: "Oi {{name}}, seu aparelho está pronto." }],
      42,
      EMPRESA
    );

    expect(SendSmsService).toHaveBeenCalledTimes(1);
    const args = mock(SendSmsService).mock.calls[0][0];
    expect(args.companyId).toBe(EMPRESA);
    expect(args.numero).toBe("5511999998888");
    expect(args.texto).toContain("João");
  });

  /*
   * O caso caro, e o motivo de a guarda existir.
   *
   * `Contact.number` nem sempre é telefone: no Instagram Direct ele guarda o
   * IGSID, 17 dígitos. A validação do `SendSmsService` só exige 10 — o IGSID
   * PASSARIA, e o provedor cobraria a tentativa de mandar SMS para um número
   * que não existe. Nada disso daria erro na tela.
   */
  it("NÃO envia para o IGSID do Instagram", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketCom("17841449794283839"));

    await ExecuteAutomationActionsService(
      [{ type: "sms", body: "Oi" }],
      42,
      EMPRESA
    );

    expect(SendSmsService).not.toHaveBeenCalled();
  });

  it("NÃO envia para contato sem número", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketCom(""));

    await ExecuteAutomationActionsService(
      [{ type: "sms", body: "Oi" }],
      42,
      EMPRESA
    );

    expect(SendSmsService).not.toHaveBeenCalled();
  });

  it("sem texto não gasta um SMS em branco", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketCom("5511999998888"));

    await ExecuteAutomationActionsService([{ type: "sms" }], 42, EMPRESA);

    expect(SendSmsService).not.toHaveBeenCalled();
  });

  it("carimba a origem, para o extrato separar do SMS de campanha", async () => {
    // Sem isto, explicar uma fatura obrigaria a adivinhar de onde veio cada
    // envio.
    mock(ShowTicketService).mockResolvedValue(ticketCom("5511999998888"));

    await ExecuteAutomationActionsService(
      [{ type: "sms", body: "Oi" }],
      42,
      EMPRESA,
      { automacao: "Pronto para retirada" }
    );

    const args = mock(SendSmsService).mock.calls[0][0];
    expect(args.origem).toContain("automacao-kanban");
    expect(args.origem).toContain("Pronto para retirada");
  });

  it("SMS recusado não impede as ações seguintes", async () => {
    // Best-effort, como o resto do executor: um número descadastrado no meio
    // da lista não pode cancelar a mensagem de WhatsApp que vem depois.
    mock(ShowTicketService).mockResolvedValue(ticketCom("5511999998888"));
    mock(SendSmsService).mockResolvedValue({
      ok: false,
      motivo: "descadastrado",
      segmentos: 0
    });

    await ExecuteAutomationActionsService(
      [
        { type: "sms", body: "Oi" },
        { type: "message", body: "Segue pelo WhatsApp" }
      ],
      42,
      EMPRESA
    );

    expect(SendWhatsAppMessage).toHaveBeenCalledTimes(1);
  });

  it("erro do serviço de SMS também não derruba o resto", async () => {
    mock(ShowTicketService).mockResolvedValue(ticketCom("5511999998888"));
    mock(SendSmsService).mockRejectedValue(new Error("provedor fora do ar"));

    await ExecuteAutomationActionsService(
      [
        { type: "sms", body: "Oi" },
        { type: "message", body: "Segue pelo WhatsApp" }
      ],
      42,
      EMPRESA
    );

    expect(SendWhatsAppMessage).toHaveBeenCalledTimes(1);
  });
});
