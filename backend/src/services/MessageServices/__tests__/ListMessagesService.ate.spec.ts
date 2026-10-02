jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    count: jest.fn(),
    findAndCountAll: jest.fn()
  }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/MessageReaction", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 7, companyId: 3 }))
}));

import ListMessagesService, { LIMITE_DO_SALTO } from "../ListMessagesService";
import Message from "../../../models/Message";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Message.findAndCountAll).mockResolvedValue({ count: 100, rows: [] });
});

const consultaDeLista = () => mock(Message.findAndCountAll).mock.calls[0][0];

describe("ListMessagesService — paginação normal", () => {
  it("página 1 traz 20 a partir do começo", async () => {
    await ListMessagesService({ ticketId: "7", companyId: 3 });
    expect(consultaDeLista().limit).toBe(20);
    expect(consultaDeLista().offset).toBe(0);
  });

  it("offset explícito vence a página (depois de um salto)", async () => {
    await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      pageNumber: "2",
      offset: 143
    });
    expect(consultaDeLista().offset).toBe(143);
  });

  it("offset inválido cai na página pedida", async () => {
    await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      pageNumber: "3",
      offset: -5
    });
    expect(consultaDeLista().offset).toBe(40);

    jest.clearAllMocks();
    mock(Message.findAndCountAll).mockResolvedValue({ count: 100, rows: [] });
    await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      pageNumber: "3",
      offset: NaN
    });
    expect(consultaDeLista().offset).toBe(40);
  });
});

describe("ListMessagesService — saltar até uma mensagem (ate)", () => {
  const alvo = { id: "wamid.X", createdAt: new Date("2026-01-01T10:00:00Z") };

  it("traz do fim até a mensagem, mais uma página de contexto", async () => {
    mock(Message.findOne).mockResolvedValue(alvo);
    mock(Message.count).mockResolvedValue(57);

    await ListMessagesService({ ticketId: "7", companyId: 3, ate: "wamid.X" });

    // 57 mais novas + a própria + 20 de contexto, a partir do começo.
    expect(consultaDeLista().limit).toBe(57 + 1 + 20);
    expect(consultaDeLista().offset).toBe(0);
  });

  it("a mensagem é procurada DENTRO da conversa e da empresa", async () => {
    mock(Message.findOne).mockResolvedValue(alvo);
    mock(Message.count).mockResolvedValue(0);

    await ListMessagesService({ ticketId: "7", companyId: 3, ate: "wamid.X" });

    const where = mock(Message.findOne).mock.calls[0][0].where;
    expect(where.ticketId).toBe("7");
    expect(where.companyId).toBe(3);
    expect(where.id).toBe("wamid.X");

    const contagem = mock(Message.count).mock.calls[0][0].where;
    expect(contagem.ticketId).toBe("7");
    expect(contagem.companyId).toBe(3);
  });

  it("mensagem que não está na conversa dá 404", async () => {
    mock(Message.findOne).mockResolvedValue(null);

    const erro: any = await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      ate: "de-outra-conversa"
    }).catch(e => e);

    expect(erro.message).toBe("ERR_NO_MESSAGE_FOUND");
    expect(Message.findAndCountAll).not.toHaveBeenCalled();
  });

  it("mensagem além do limite é recusada, não truncada", async () => {
    mock(Message.findOne).mockResolvedValue(alvo);
    mock(Message.count).mockResolvedValue(LIMITE_DO_SALTO);

    const erro: any = await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      ate: "wamid.X"
    }).catch(e => e);

    expect(erro.message).toBe("ERR_MESSAGE_TOO_OLD");
    expect(Message.findAndCountAll).not.toHaveBeenCalled();
  });

  it("o filtro de fila do atendente vale também para o salto", async () => {
    mock(Message.findOne).mockResolvedValue(alvo);
    mock(Message.count).mockResolvedValue(3);

    await ListMessagesService({
      ticketId: "7",
      companyId: 3,
      ate: "wamid.X",
      queues: [1, 2]
    });

    expect(mock(Message.findOne).mock.calls[0][0].where.queueId).toBeDefined();
    expect(mock(Message.count).mock.calls[0][0].where.queueId).toBeDefined();
  });
});
