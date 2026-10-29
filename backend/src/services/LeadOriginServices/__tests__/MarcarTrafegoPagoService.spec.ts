jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), bulkCreate: jest.fn() }
}));

jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import {
  MarcarTrafegoPago,
  MarcarTrafegoPagoPelaOrigem
} from "../MarcarTrafegoPagoService";
import {
  escolherEtiquetaDeOrigem,
  ehNomeAgrupado
} from "../../../helpers/etiquetaDeOrigem";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import TicketOrigin from "../../../models/TicketOrigin";

const m = (x: unknown) => x as unknown as jest.Mock;

/*
 * A irmã do "Orgânico" (RC Tech, 29/10): o atendimento que veio de anúncio
 * ganha a etiqueta "Tráfego Pago" — só onde a empresa a criou, só com origem
 * paga GRAVADA, sem duplicar, e sem nunca lançar.
 */
describe("etiqueta de origem: o nome", () => {
  it("aceita o exato e o agrupado, ignora maiúscula/espaço, não aceita sem acento nem 'contém'", () => {
    const tags = [
      { id: 1, name: "TRAFEGO PAGO NOVA ESTRATEGIA" },
      { id: 2, name: "TRAFEGO PAGO PARCELAMENTO 21X" },
      { id: 3, name: "Trafego Pago" },
      { id: 4, name: "  ORIGEM  |  Tráfego   Pago " }
    ];
    expect(escolherEtiquetaDeOrigem(tags, "tráfego pago")?.id).toBe(4);
    expect(escolherEtiquetaDeOrigem([{ id: 5, name: "tráfego pago" }, ...tags], "tráfego pago")?.id).toBe(5);
    expect(escolherEtiquetaDeOrigem(tags.slice(0, 3), "tráfego pago")).toBeNull();
    expect(ehNomeAgrupado("| Tráfego Pago", "tráfego pago")).toBe(false);
    expect(ehNomeAgrupado("Tráfego Pago | Meta", "tráfego pago")).toBe(false);
  });
});

describe("MarcarTrafegoPago (referral da Meta)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(TicketTag.findAll).mockResolvedValue([]);
    m(TicketTag.bulkCreate).mockResolvedValue([]);
  });

  it("não faz nada, e não cria nada, onde a empresa não tem a etiqueta", async () => {
    m(Tag.findAll).mockResolvedValue([{ id: 555, name: "TRAFEGO PAGO NOVA ESTRATEGIA" }]);
    await expect(MarcarTrafegoPago([10], 52)).resolves.toBe(0);
    expect(TicketTag.bulkCreate).not.toHaveBeenCalled();
    expect(TicketTag.findAll).not.toHaveBeenCalled();
  });

  it("etiqueta o atendimento, sem duplicar quem já tem", async () => {
    m(Tag.findAll).mockResolvedValue([{ id: 900, name: "ORIGEM | Tráfego Pago" }]);
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 11 }]);
    await expect(MarcarTrafegoPago([10, 11, 10], 52)).resolves.toBe(1);
    expect(TicketTag.bulkCreate).toHaveBeenCalledWith([{ ticketId: 10, tagId: 900 }]);
  });

  it("nunca lança, e ignora chamada vazia", async () => {
    m(Tag.findAll).mockRejectedValue(new Error("banco fora"));
    await expect(MarcarTrafegoPago([10], 52)).resolves.toBe(0);
    await expect(MarcarTrafegoPago([], 52)).resolves.toBe(0);
    await expect(MarcarTrafegoPago([10], 0)).resolves.toBe(0);
  });
});

describe("MarcarTrafegoPagoPelaOrigem (TicketOrigins)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(Tag.findAll).mockResolvedValue([{ id: 900, name: "ORIGEM | Tráfego Pago" }]);
    m(TicketTag.findAll).mockResolvedValue([]);
    m(TicketTag.bulkCreate).mockResolvedValue([]);
  });

  it("só google, meta e tiktok contam; instagram, site e outro não", async () => {
    m(TicketOrigin.findAll).mockResolvedValue([
      { ticketId: 1, plataforma: "google" },
      { ticketId: 2, plataforma: "meta" },
      { ticketId: 3, plataforma: "tiktok" },
      { ticketId: 4, plataforma: "instagram" },
      { ticketId: 5, plataforma: "site" },
      { ticketId: 6, plataforma: "outro" }
    ]);
    await expect(MarcarTrafegoPagoPelaOrigem([1, 2, 3, 4, 5, 6], 52)).resolves.toBe(3);
    expect(TicketTag.bulkCreate).toHaveBeenCalledWith([
      { ticketId: 1, tagId: 900 },
      { ticketId: 2, tagId: 900 },
      { ticketId: 3, tagId: 900 }
    ]);
  });

  it("lê a origem GRAVADA da empresa (não a que chegou)", async () => {
    m(TicketOrigin.findAll).mockResolvedValue([{ ticketId: 7, plataforma: "site" }]);
    await expect(MarcarTrafegoPagoPelaOrigem([7], 52)).resolves.toBe(0);
    expect(m(TicketOrigin.findAll).mock.calls[0][0].where.companyId).toBe(52);
    expect(TicketTag.bulkCreate).not.toHaveBeenCalled();
  });

  it("sem a etiqueta nem consulta a origem", async () => {
    m(Tag.findAll).mockResolvedValue([{ id: 7, name: "IPHONE" }]);
    await expect(MarcarTrafegoPagoPelaOrigem([1], 52)).resolves.toBe(0);
    expect(TicketOrigin.findAll).not.toHaveBeenCalled();
  });

  it("nunca lança", async () => {
    m(TicketOrigin.findAll).mockRejectedValue(new Error("banco fora"));
    await expect(MarcarTrafegoPagoPelaOrigem([1], 52)).resolves.toBe(0);
  });
});
