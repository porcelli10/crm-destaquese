/*
 * QUANDO a saudação ao aceitar é pedida — e, principalmente, quando NÃO é.
 *
 * A saudação sai por opt-in explícito (`saudacaoAoAceitar`), e não por dedução
 * a partir de `actionUserId` ou `actionOrigin`. O que estes testes protegem é
 * essa escolha: com dedução, cada caminho novo que abre um atendimento
 * nasceria mandando mensagem ao cliente sem ninguém ter pedido — e a mensagem
 * já chegou quando alguém nota.
 *
 * Os caminhos que atravessam o MESMO `pending -> open` e não devem mandar:
 * o aceite pelo celular, o "assumir ao responder", o disparo de template, o
 * rateio automático e a automação "Vincular Responsável".
 */
const ticketFake = {
  id: 77,
  uuid: "uuid-77",
  status: "pending",
  queueId: 3,
  userId: null,
  contact: { number: "5511999999999", name: "Cliente" },
  user: null,
  companyId: 1,
  isGroup: false,
  update: jest.fn(),
  reload: jest.fn(),
  save: jest.fn()
};

jest.mock("../ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ update: jest.fn(), save: jest.fn() }))
}));
jest.mock("../DispatchTicketAcceptedWebhook", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ enviada: false })
}));
jest.mock("../DispatchAutomationWebhook", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../RemoverEtiquetaDeSuporteService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ removida: false }))
}));
jest.mock("../EnviarSaudacaoAoAceitarService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ enviada: true }))
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ value: "disabled" }))
}));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 9, name: "Atendente" }))
}));
jest.mock("../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 1, greetingMessage: "" }))
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WbotServices/wbotMessageListener", () => ({ verifyMessage: jest.fn() }));
jest.mock("../../../helpers/GetTicketWbot", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/CheckContactOpenTickets", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/SetTicketMessagesAsRead", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../libs/socket", () => {
  const cadeia: any = { to: () => cadeia, emit: () => cadeia };
  return { getIO: () => cadeia };
});
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn(async () => null) }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(async () => ({ id: 1 })) }
}));

import UpdateTicketService from "../UpdateTicketService";
import ShowTicketService from "../ShowTicketService";
import EnviarSaudacaoAoAceitarService from "../EnviarSaudacaoAoAceitarService";

const mock = (fn: any) => fn as jest.Mock;

const ticketComo = (estado: any) => {
  const t: any = {
    ...ticketFake,
    ...estado,
    update: jest.fn(async (dados: any) => {
      Object.entries(dados).forEach(([campo, valor]) => {
        if (valor !== undefined) t[campo] = valor;
      });
      return t;
    }),
    reload: jest.fn(async () => t),
    save: jest.fn()
  };
  return t;
};

const aceitar = async (extras: any = {}) => {
  const t = ticketComo({ status: "pending", userId: null, user: null });
  mock(ShowTicketService).mockResolvedValue(t);

  return UpdateTicketService({
    ticketId: 77,
    ticketData: { status: "open", userId: 9 },
    companyId: 1,
    actionUserId: "9",
    ...extras
  } as any);
};

beforeEach(() => jest.clearAllMocks());

describe("com a bandeira — os três botões Aceitar do painel", () => {
  it("manda a saudação, com a empresa e quem clicou", async () => {
    await aceitar({ saudacaoAoAceitar: true });

    expect(mock(EnviarSaudacaoAoAceitarService)).toHaveBeenCalledTimes(1);
    const arg = mock(EnviarSaudacaoAoAceitarService).mock.calls[0][0];
    expect(arg.companyId).toBe(1);
    expect(arg.userId).toBe(9);
    expect(arg.ticket.id).toBe(77);
  });

  it("se apresenta como quem foi ESCOLHIDO, não como o login que clicou", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 40 },
      companyId: 1,
      actionUserId: "12",
      saudacaoAoAceitar: true
    } as any);

    const arg = mock(EnviarSaudacaoAoAceitarService).mock.calls[0][0];
    expect(arg.userId).toBe(40);
  });
});

describe("sem a bandeira — todo o resto", () => {
  /*
   * O caso que mais importa: o aceite pelo CELULAR. O atendente já respondeu
   * pelo aparelho, e a apresentação chegaria DEPOIS da resposta dele — para o
   * cliente, o CRM falando por cima de uma conversa que já começou.
   */
  it("o aceite pelo celular não manda", async () => {
    await aceitar({ actionOrigin: "phone", actionUserId: null });

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });

  it("o rateio automático não manda", async () => {
    await aceitar({ naoPausarAgente: true, actionUserId: null });

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });

  it("um PUT comum, sem a opção, não manda", async () => {
    await aceitar();

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });
});

describe("só no ACEITE, e não em qualquer abertura", () => {
  /*
   * Reabrir um atendimento encerrado passa pelo mesmo `status: "open"` e pela
   * mesma bandeira (o botão do cabeçalho a manda sempre que o status é open).
   * Quem separa os dois é a transição `pending -> open` aqui dentro — sem
   * ela, o cliente que volta a escrever meses depois receberia de novo uma
   * apresentação de alguém que ele já conhece.
   */
  it("reabrir um atendimento fechado não manda saudação", async () => {
    const t = ticketComo({ status: "closed", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      actionUserId: "9",
      saudacaoAoAceitar: true
    } as any);

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });

  it("transferir um atendimento já aberto não manda saudação", async () => {
    const t = ticketComo({ status: "open", userId: 4, user: { id: 4 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      actionUserId: "2",
      saudacaoAoAceitar: true
    } as any);

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });

  it("finalizar não manda saudação", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "9",
      saudacaoAoAceitar: true
    } as any);

    expect(mock(EnviarSaudacaoAoAceitarService)).not.toHaveBeenCalled();
  });
});
