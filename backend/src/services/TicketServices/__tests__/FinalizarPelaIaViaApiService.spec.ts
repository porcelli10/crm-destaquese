/*
 * O agente de IA finaliza a conversa que resolveu (16/11/2026). O que se
 * protege: só fecha o atendimento da conexão do token, SEM dono, fora do
 * Suporte e sem a trava de etapa; fecha sem a mensagem de encerramento.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../TravaDaRaiaAoFinalizarService", () => ({
  __esModule: true,
  default: jest.fn(async () => null)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import Whatsapp from "../../../models/Whatsapp";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import UpdateTicketService from "../UpdateTicketService";
import TravaDaRaiaAoFinalizarService from "../TravaDaRaiaAoFinalizarService";
import FinalizarPelaIaViaApiService from "../FinalizarPelaIaViaApiService";

const ticket = (extra: Record<string, unknown> = {}) => ({
  id: 55,
  status: "pending",
  isGroup: false,
  userId: null,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  (Whatsapp.findByPk as jest.Mock).mockResolvedValue({ id: 26, companyId: 10 });
  (FindContactByNumber as jest.Mock).mockResolvedValue({ id: 900 });
  (Ticket.findOne as jest.Mock).mockResolvedValue(ticket());
  (TicketTag.findAll as jest.Mock).mockResolvedValue([]);
  (TravaDaRaiaAoFinalizarService as jest.Mock).mockResolvedValue(null);
});

const chamar = () =>
  FinalizarPelaIaViaApiService({ whatsappId: 26, number: "5531999990000", motivo: "agendou" });

describe("FinalizarPelaIaViaApiService", () => {
  it("fecha o atendimento pendente sem dono, pela IA e sem mensagem de encerramento", async () => {
    await expect(chamar()).resolves.toEqual({ ticketId: 55, finalizado: true });
    expect(Ticket.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contactId: 900, companyId: 10, whatsappId: 26 } })
    );
    expect(UpdateTicketService).toHaveBeenCalledWith({
      ticketData: { status: "closed" },
      ticketId: 55,
      companyId: 10,
      actionOrigin: "ai",
      semMensagemDeEncerramento: true
    });
  });

  it.each([
    ["ja_fechado", ticket({ status: "closed" })],
    ["com_dono", ticket({ status: "open", userId: 3 })],
    ["grupo", ticket({ isGroup: true })]
  ])("não fecha: %s", async (motivo, t) => {
    (Ticket.findOne as jest.Mock).mockResolvedValue(t);
    await expect(chamar()).resolves.toEqual({ ticketId: 55, finalizado: false, motivo });
    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  it("não fecha quem está no Suporte", async () => {
    (TicketTag.findAll as jest.Mock).mockResolvedValue([{ tag: { name: " Suporte " } }]);
    await expect(chamar()).resolves.toEqual({ ticketId: 55, finalizado: false, motivo: "suporte" });
    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  it("respeita a trava de etapa antes de finalizar", async () => {
    (TravaDaRaiaAoFinalizarService as jest.Mock).mockResolvedValue({ raia: "Em aberto" });
    await expect(chamar()).resolves.toEqual({ ticketId: 55, finalizado: false, motivo: "raia_em_aberto" });
    expect(UpdateTicketService).not.toHaveBeenCalled();
  });

  it("sem contato ou sem atendimento nesta conexão, não fecha nada", async () => {
    (FindContactByNumber as jest.Mock).mockResolvedValueOnce(null);
    await expect(chamar()).resolves.toEqual({ finalizado: false, motivo: "sem_contato" });
    (Ticket.findOne as jest.Mock).mockResolvedValueOnce(null);
    await expect(chamar()).resolves.toEqual({ finalizado: false, motivo: "sem_atendimento" });
    expect(UpdateTicketService).not.toHaveBeenCalled();
  });
});
