/*
 * Leads de tráfego pago pela API externa (relatório diário do Rafael, 14/10/2026).
 *
 * O que se protege: só entra quem tem PROVA de Google/Meta (referral, marcador
 * ou origem manual google/meta) — "instagram" dito à mão sem referral é
 * orgânico e fica de fora; a precedência manual > referral > marcador; o nome
 * igual ao número vira nulo; a ficha só traz campo preenchido; a coluna do
 * Kanban vem com o papel; janela com teto.
 */
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/TicketReferral", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketOrigin", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/ContactAgentField", () => ({ __esModule: true, default: { findAll: jest.fn() } }));

import Whatsapp from "../../../models/Whatsapp";
import Ticket from "../../../models/Ticket";
import TicketReferral from "../../../models/TicketReferral";
import TicketOrigin from "../../../models/TicketOrigin";
import TicketTag from "../../../models/TicketTag";
import ContactAgentField from "../../../models/ContactAgentField";
import LeadsDeTrafegoViaApiService from "../LeadsDeTrafegoViaApiService";

const t = (id: number, extra: any = {}) => ({
  id, contactId: 100 + id, status: "open", closeReason: null, lastMessageFromMe: false, leadSource: null,
  createdAt: new Date("2026-10-14T12:00:00Z"), contact: { id: 100 + id, name: `Lead ${id}`, number: `55119${id}` }, ...extra
});

describe("LeadsDeTrafegoViaApiService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Whatsapp.findByPk as jest.Mock).mockResolvedValue({ id: 5, companyId: 9 });
    (TicketReferral.findAll as jest.Mock).mockResolvedValue([]);
    (TicketOrigin.findAll as jest.Mock).mockResolvedValue([]);
    (TicketTag.findAll as jest.Mock).mockResolvedValue([]);
    (ContactAgentField.findAll as jest.Mock).mockResolvedValue([]);
  });

  it("recusa conexão inexistente", async () => {
    (Whatsapp.findByPk as jest.Mock).mockResolvedValue(null);
    await expect(LeadsDeTrafegoViaApiService({ whatsappId: 1 })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("só devolve quem tem prova de Google/Meta, com a precedência do relatório", async () => {
    (Ticket.findAll as jest.Mock).mockResolvedValue([
      t(1), // sem nada → fora
      t(2), // referral → meta
      t(3), // marcador google → google
      t(4, { leadSource: "instagram" }), // manual orgânico sem referral → fora
      t(5, { leadSource: "instagram" }), // manual instagram + referral = confirma → meta (fica a prova)
      t(6, { leadSource: "google" }), // manual google → google
      t(7, { leadSource: "indicacao" }) // manual vence a prova e não é pago → fora
    ]);
    (TicketReferral.findAll as jest.Mock).mockResolvedValue([
      { ticketId: 2, headline: "Anúncio tela", sourceType: "ad" },
      { ticketId: 5, headline: "Anúncio bateria", sourceType: "ad" },
      { ticketId: 7, headline: "x", sourceType: "ad" }
    ]);
    (TicketOrigin.findAll as jest.Mock).mockResolvedValue([{ ticketId: 3, plataforma: "google", campanha: "Conserto SP" }]);
    const r = await LeadsDeTrafegoViaApiService({ whatsappId: 5, horas: 24 });
    expect(r.leads.map(l => [l.ticketId, l.platform])).toEqual([[2, "meta"], [3, "google"], [5, "meta"], [6, "google"]]);
    expect(r.total).toBe(4);
    expect(r.porPlataforma).toEqual({ google: 2, meta: 2 });
    expect(r.leads[0].campaign).toBe("Anúncio tela");
    expect(r.leads[1].campaign).toBe("Conserto SP");
    const where = (Ticket.findAll as jest.Mock).mock.calls[0][0].where;
    expect(where.companyId).toBe(9);
    expect(where.isGroup).toBe(false);
  });

  it("nome igual ao número vira nulo; ficha só com campo preenchido; coluna com papel", async () => {
    (Ticket.findAll as jest.Mock).mockResolvedValue([
      t(2, { contact: { id: 102, name: "551192", number: "551192" }, status: "closed", closeReason: "Sem interesse", lastMessageFromMe: true })
    ]);
    (TicketReferral.findAll as jest.Mock).mockResolvedValue([{ ticketId: 2, headline: null, sourceType: "ad" }]);
    (TicketTag.findAll as jest.Mock).mockResolvedValue([{ ticketId: 2, tagId: 30, tag: { id: 30, name: "Agendado", kanban: 1, papel: "scheduled" } }]);
    (ContactAgentField.findAll as jest.Mock).mockResolvedValue([
      { contactId: 102, name: "Aparelho", value: "iPhone 11" },
      { contactId: 102, name: "Serviço", value: "  " },
      { contactId: 102, name: "Nome", value: "Carla" }
    ]);
    const r = await LeadsDeTrafegoViaApiService({ whatsappId: 5 });
    const l = r.leads[0];
    expect(l.name).toBeNull();
    expect(l.ficha).toEqual({ Aparelho: "iPhone 11", Nome: "Carla" });
    expect(l.column).toEqual({ id: 30, name: "Agendado", papel: "scheduled" });
    expect(l.status).toBe("closed");
    expect(l.closeReason).toBe("Sem interesse");
    expect(l.lastMessageFromMe).toBe(true);
    expect(l.campaign).toBeNull();
  });

  it("janela: padrão 24 h, teto 31 dias, `desde` vence `horas`", async () => {
    (Ticket.findAll as jest.Mock).mockResolvedValue([]);
    const r1 = await LeadsDeTrafegoViaApiService({ whatsappId: 5 });
    expect(Date.parse(r1.periodo.ate) - Date.parse(r1.periodo.de)).toBeCloseTo(24 * 3600e3, -3);
    const r2 = await LeadsDeTrafegoViaApiService({ whatsappId: 5, horas: 99999 });
    expect(Date.parse(r2.periodo.ate) - Date.parse(r2.periodo.de)).toBeCloseTo(31 * 24 * 3600e3, -3);
    const desde = new Date(Date.now() - 5 * 3600e3).toISOString();
    const r3 = await LeadsDeTrafegoViaApiService({ whatsappId: 5, horas: 1, desde });
    expect(r3.periodo.de).toBe(desde);
    expect(r3.leads).toEqual([]);
    expect(ContactAgentField.findAll).not.toHaveBeenCalled();
  });
});
