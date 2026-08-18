/*
 * O que o UpdateTicketService DISPARA em cada mudança de status: os eventos
 * do webhook de automação e os do socket.
 *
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
jest.mock("../SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ moved: true }))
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
/*
 * O socket precisa CAPTURAR o que foi emitido, nao so engolir: e no payload
 * que mora a diferenca entre "o ticket sumiu" e "o ticket mudou de aba".
 * A cadeia .to().to().emit() devolve ela mesma, entao qualquer encadeamento
 * cai no mesmo emit.
 */
const mockEmits: { evento: string; payload: any }[] = [];
jest.mock("../../../libs/socket", () => {
  const cadeia: any = {
    to: () => cadeia,
    emit: (evento: string, payload: any) => {
      mockEmits.push({ evento, payload });
      return cadeia;
    }
  };
  return { getIO: () => cadeia };
});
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

import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";

const eventosEnviados = (): string[] =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1].event);

const payloadDo = (evento: string): any =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1]).find(p => p.event === evento);

beforeEach(() => {
  jest.clearAllMocks();
  mockEmits.length = 0;
});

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

  it("tira o card de QUALQUER coluna do Kanban", async () => {
    /*
     * A coluna é uma etiqueta no ticket, e devolver mexia só em status e
     * atendente: o atendimento voltava para Aguardando e o card continuava
     * parado em "Suporte", como se alguém ainda estivesse naquela etapa.
     *
     * `tagId: null` é "nenhuma coluna" — "Em aberto" é a AUSÊNCIA de etiqueta,
     * não uma etiqueta de destino.
     */
    await devolver();

    expect(mock(SetTicketKanbanColumnService)).toHaveBeenCalledWith({
      ticketId: 77,
      tagId: null,
      companyId: 1
    });
  });

  it("falhar ao tirar da coluna NÃO impede a devolução", async () => {
    /*
     * Card parado na coluna é um incômodo; botão que não funciona é um
     * atendimento preso com quem já saiu.
     */
    mock(SetTicketKanbanColumnService).mockRejectedValueOnce(
      new Error("banco fora")
    );

    await expect(devolver()).resolves.toBeDefined();
    expect(eventosEnviados()).toContain("ticket.returned");
  });
});

describe("o que já existia continua igual", () => {
  it("aceitar NÃO tira o card da coluna — só devolver faz isso", async () => {
    /*
     * Aceitar é começar a tratar, e a etapa do funil continua valendo. Se
     * aceitar limpasse a coluna, abrir a conversa para responder jogaria o
     * lead para fora do pipeline.
     */
    const t = ticketComo({ status: "pending", userId: null, user: undefined });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(mock(SetTicketKanbanColumnService)).not.toHaveBeenCalled();
  });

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

/*
 * O "delete" do socket significa DUAS coisas neste sistema, e quem está com a
 * conversa aberta escuta o mesmo canal da lista:
 *
 *   sem motivo            o ticket foi apagado (DELETE /tickets/:id)
 *   motivo mudouDePainel  ele só saiu da lista do status antigo
 *
 * Sem essa distinção, aceitar um atendimento expulsava quem aceitou: a lista
 * ia para Atendendo e a conversa da direita voltava para "Selecione um
 * ticket". O bug não dá erro em lugar nenhum — some com a tela e pronto.
 */
describe("o delete do socket diz POR QUE o card saiu", () => {
  const deletesEmitidos = () =>
    mockEmits.filter(e => e.payload?.action === "delete").map(e => e.payload);

  it("aceitar (pending -> open) manda o motivo mudouDePainel", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    const deletes = deletesEmitidos();

    expect(deletes.length).toBeGreaterThan(0);
    deletes.forEach(d => {
      expect(d.motivo).toBe("mudouDePainel");
      expect(d.ticketId).toBe(77);
    });
  });

  it("devolver para a fila (open -> pending) também", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);

    deletesEmitidos().forEach(d => expect(d.motivo).toBe("mudouDePainel"));
  });

  /*
   * Status igual e mesmo atendente não tiram o card de lista nenhuma, então
   * não há por que anunciar saída.
   */
  it("mudança que não troca de painel não emite delete", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(deletesEmitidos()).toHaveLength(0);
  });

  /*
   * O update continua saindo com o ticket inteiro: é ele que entrega o
   * atendimento já no painel novo, e é dele que a conversa aberta tira o
   * status novo.
   */
  it("o update do ticket continua sendo emitido", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    const updates = mockEmits.filter(e => e.payload?.action === "update");

    expect(updates.length).toBeGreaterThan(0);
    expect(updates[0].payload.ticket.id).toBe(77);
    expect(updates[0].payload.motivo).toBeUndefined();
  });
});
