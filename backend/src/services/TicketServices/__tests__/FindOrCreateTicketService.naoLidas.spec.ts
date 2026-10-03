/*
 * O contador de não lidas SOBE a cada mensagem recebida.
 *
 * Os canais oficial e uazapi passavam `1` fixo, gravado por cima: cinco
 * mensagens sem resposta apareciam como "1".
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import FindOrCreateTicketService, {
  SOMAR_UMA_NAO_LIDA
} from "../FindOrCreateTicketService";
import Ticket from "../../../models/Ticket";
import Setting from "../../../models/Setting";
import Whatsapp from "../../../models/Whatsapp";
import ShowTicketService from "../ShowTicketService";

const mock = (fn: any) => fn as jest.Mock;

const contato: any = { id: 5, isGroup: false };

const ticketAberto = (unreadMessages: number) => ({
  id: 77,
  status: "open",
  whatsappId: 3,
  companyId: 1,
  contactId: 5,
  unreadMessages,
  update: jest.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue(null);
  mock(Whatsapp.findOne).mockResolvedValue(null);
  mock(ShowTicketService).mockImplementation(async (id: any) => ({
    id,
    setDataValue: jest.fn()
  }));
});

describe("contador de não lidas", () => {
  it("mensagem recebida soma 1 ao que já havia", async () => {
    const t = ticketAberto(4);
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, SOMAR_UMA_NAO_LIDA, 1);

    expect(t.update.mock.calls[0][0]).toMatchObject({ unreadMessages: 5 });
  });

  it("a primeira não lida é 1, mesmo com o contador nulo", async () => {
    const t = ticketAberto(null as any);
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, SOMAR_UMA_NAO_LIDA, 1);

    expect(t.update.mock.calls[0][0]).toMatchObject({ unreadMessages: 1 });
  });

  it("número comum continua sendo valor ABSOLUTO (resposta nossa zera)", async () => {
    const t = ticketAberto(4);
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, 0, 1);

    expect(t.update.mock.calls[0][0]).toMatchObject({ unreadMessages: 0 });
  });
});
