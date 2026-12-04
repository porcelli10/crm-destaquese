jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), increment: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ emit: jest.fn() }) })
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/EhParticipanteDoTicket", () => ({ idsDosParticipantes: jest.fn() }));

import Ticket from "../../../models/Ticket";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import AvisarNoPainelService from "../../TicketServices/AvisarNoPainelService";
import EmitTicketUpdate from "../../TicketServices/EmitTicketUpdate";
import { idsDosParticipantes } from "../../TicketServices/EhParticipanteDoTicket";
import AvisarNotaInternaService from "../AvisarNotaInternaService";

const nota: any = { id: 1, ticketId: 10, note: "ver o orçamento" };

describe("AvisarNotaInternaService — badge de não lida", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ListSettingsServiceOne as jest.Mock).mockResolvedValue({ value: "enabled" });
    (Ticket.findOne as jest.Mock).mockResolvedValue({ id: 10, userId: 5 });
    (idsDosParticipantes as jest.Mock).mockResolvedValue([]);
  });

  it("nota de outra pessoa acende o badge do atendimento e avisa a lista", async () => {
    await AvisarNotaInternaService(nota, 9, 2, "Ana");
    expect(Ticket.increment).toHaveBeenCalledWith("unreadMessages", {
      by: 1,
      where: { id: 10, companyId: 9 },
      silent: true
    });
    expect(EmitTicketUpdate).toHaveBeenCalledWith(10, 9);
    expect(AvisarNoPainelService).toHaveBeenCalled();
  });

  it("nota do próprio dono, sem participantes, não acende nada", async () => {
    await AvisarNotaInternaService(nota, 9, 5, "Dono");
    expect(Ticket.increment).not.toHaveBeenCalled();
  });

  it("com a nota interna desligada na empresa, não acende", async () => {
    (ListSettingsServiceOne as jest.Mock).mockResolvedValue({ value: "disabled" });
    await AvisarNotaInternaService(nota, 9, 2, "Ana");
    expect(Ticket.increment).not.toHaveBeenCalled();
  });
});
