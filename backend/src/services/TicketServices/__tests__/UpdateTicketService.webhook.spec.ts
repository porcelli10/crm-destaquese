/*
 * Quais eventos o webhook de automação recebe em cada mudança de status.
 *
 * É o contrato com o agente de IA (`agente-atendimento-whatsapp`, em
 * `lib/crm.ts`): `ticket.accepted`/`ticket.assigned` pausam o agente,
 * `ticket.closed`/`ticket.resolved`/`ticket.returned` o retomam. Errar aqui
 * não dá erro em lugar nenhum — só faz o robô responder por cima do humano,
 * ou o cliente ficar sem resposta de ninguém.
 *
 * O serviço tem muita dependência de infraestrutura; aqui tudo o que não é a
 * decisão do evento vira mock.
 */
const ticketFake = {
  id: 77,
  uuid: "uuid-77",
  status: "open",
  queueId: 3,
  userId: 9,
  contact: { number: "5511999999999", name: "Cliente" },
  user: { id: 9 },
  companyId: 1,
  isGroup: false,
  update: jest.fn(),
  reload: jest.fn(),
  save: jest.fn()
};

jest.mock("../ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ update: jest.fn(), save: jest.fn() }))
}));
jest.mock("../DispatchTicketAcceptedWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  default: jest.fn()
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
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/wbotMessageListener", () => ({
  verifyMessage: jest.fn()
}));
jest.mock("../../../helpers/GetTicketWbot", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/CheckContactOpenTickets", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/SetTicketMessagesAsRead", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ to: () => ({ to: () => ({ emit: jest.fn() }) }), emit: jest.fn() }), emit: jest.fn() })
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  // O serviço lê a configuração de avaliação logo no começo; sem isto ele
  // estoura antes de chegar ao webhook, e o erro é engolido pelo catch.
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
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import DispatchTicketAcceptedWebhook from "../DispatchTicketAcceptedWebhook";

const mock = (fn: any) => fn as jest.Mock;

/**
 * Monta o ticket no estado ANTES da mudança.
 *
 * O `update` **ignora campo `undefined`**, como o do Sequelize: a tela de
 * "Retornar" manda só `status` e `userId`, então `queueId` chega indefinido e
 * o valor atual tem de sobreviver. Um mock que atribuísse `undefined` faria o
 * teste acusar perda de fila que não acontece na produção.
 */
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

const eventosEnviados = (): string[] =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1].event);

const payloadDo = (evento: string): any =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1]).find(p => p.event === evento);

beforeEach(() => jest.clearAllMocks());

describe("devolver para a fila (open -> pending)", () => {
  const devolver = async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);
  };

  it("dispara ticket.returned", async () => {
    await devolver();

    expect(eventosEnviados()).toContain("ticket.returned");
  });

  it("o payload diz de quem era o atendimento e que agora não é de ninguém", async () => {
    await devolver();

    const payload = payloadDo("ticket.returned");
    expect(payload).toMatchObject({
      event: "ticket.returned",
      number: "5511999999999",
      contactName: "Cliente",
      ticketId: 77,
      ticketUuid: "uuid-77",
      queueId: 3,
      userId: null,
      previousUserId: 9,
      companyId: 1
    });
  });

  it("não dispara accepted nem assigned junto", async () => {
    await devolver();

    expect(DispatchTicketAcceptedWebhook).not.toHaveBeenCalled();
    expect(eventosEnviados()).not.toContain("ticket.assigned");
    expect(eventosEnviados()).not.toContain("ticket.closed");
  });
});

describe("o que já existia continua igual", () => {
  it("aceitar (pending -> open) dispara ticket.accepted, e não returned", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: undefined });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalled();
    expect(eventosEnviados()).not.toContain("ticket.returned");
  });

  it("encerrar dispara ticket.closed, e não returned", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1
    } as any);

    expect(eventosEnviados()).toContain("ticket.closed");
    expect(eventosEnviados()).not.toContain("ticket.returned");
  });
});
