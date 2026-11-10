/*
 * A reabertura confere se o agente de IA está calado — mas só quando quem
 * reabriu foi o CLIENTE. Avisos da loja (O.S., cobrança, template, campanha)
 * reabrem com não lidas = 0 e não podem encher o Suporte.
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
jest.mock("../SuporteAoReabrirComAgenteCaladoService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import FindOrCreateTicketService, { SOMAR_UMA_NAO_LIDA } from "../FindOrCreateTicketService";
import Ticket from "../../../models/Ticket";
import Setting from "../../../models/Setting";
import Whatsapp from "../../../models/Whatsapp";
import ShowTicketService from "../ShowTicketService";
import SuporteAoReabrirComAgenteCaladoService from "../SuporteAoReabrirComAgenteCaladoService";

const mock = (fn: any) => fn as jest.Mock;
const contato: any = { id: 5, isGroup: false };

const ticket = (status: string) => ({
  id: 77,
  status,
  whatsappId: 3,
  companyId: 52,
  contactId: 5,
  unreadMessages: 0,
  update: jest.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue(null);
  mock(Whatsapp.findOne).mockResolvedValue(null);
  mock(ShowTicketService).mockImplementation(async (id: any) => ({ id, setDataValue: jest.fn() }));
});

describe("reabertura × agente calado", () => {
  it("mensagem RECEBIDA reabrindo um fechado → confere o agente calado", async () => {
    mock(Ticket.findOne).mockResolvedValue(ticket("closed"));

    await FindOrCreateTicketService(contato, 3, SOMAR_UMA_NAO_LIDA, 52);

    expect(SuporteAoReabrirComAgenteCaladoService).toHaveBeenCalledWith(52, 77);
  });

  it("canal que passa não lidas positivas (Instagram, Hub: 1) também confere", async () => {
    mock(Ticket.findOne).mockResolvedValue(ticket("closed"));

    await FindOrCreateTicketService(contato, 3, 1, 52);

    expect(SuporteAoReabrirComAgenteCaladoService).toHaveBeenCalledWith(52, 77);
  });

  it("aviso da LOJA (não lidas = 0) reabrindo → não confere", async () => {
    mock(Ticket.findOne).mockResolvedValue(ticket("closed"));

    await FindOrCreateTicketService(contato, 3, 0, 52);

    expect(SuporteAoReabrirComAgenteCaladoService).not.toHaveBeenCalled();
  });

  it("ticket que já estava pendente ou aberto → não confere (não é reabertura)", async () => {
    for (const status of ["pending", "open"]) {
      mock(Ticket.findOne).mockResolvedValue(ticket(status));
      await FindOrCreateTicketService(contato, 3, SOMAR_UMA_NAO_LIDA, 52);
    }

    expect(SuporteAoReabrirComAgenteCaladoService).not.toHaveBeenCalled();
  });
});
