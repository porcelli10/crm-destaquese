jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));

jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), bulkCreate: jest.fn(), destroy: jest.fn() }
}));

jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../models/TicketReferral", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import MarcarEtiquetasDeOrigem, {
  acharEtiquetaDaPlataforma,
  nomeDaEtiquetaDeCampanha,
  plataformaDoAtendimento
} from "../MarcarEtiquetasDeOrigemService";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import TicketOrigin from "../../../models/TicketOrigin";
import TicketReferral from "../../../models/TicketReferral";

const m = (x: unknown) => x as unknown as jest.Mock;

/*
 * IBTECH 05/11: a frase do anúncio da Meta estava mapeada para "Google" e o
 * agente punha "Google" no card. Agora a etiqueta de origem é do CRM, pela prova.
 */
describe("regras puras", () => {
  it("referral da Meta vence a plataforma gravada; 'outro' não vira etiqueta", () => {
    expect(plataformaDoAtendimento(true, "google")).toBe("meta");
    expect(plataformaDoAtendimento(false, "google")).toBe("google");
    expect(plataformaDoAtendimento(false, "outro")).toBeNull();
    expect(plataformaDoAtendimento(false, null)).toBeNull();
  });

  it("nome da campanha: tira o '|' que viraria grupo e ignora id numérico", () => {
    expect(nomeDaEtiquetaDeCampanha("maxtec (lg | samsung)")).toBe("maxtec (lg / samsung)");
    expect(nomeDaEtiquetaDeCampanha("  Maxtec   Ariston ")).toBe("Maxtec Ariston");
    expect(nomeDaEtiquetaDeCampanha("24047418162")).toBeNull();
    expect(nomeDaEtiquetaDeCampanha("")).toBeNull();
  });

  it("acha 'Google Ads' e 'ORIGEM | Meta', exato vence agrupado, coluna do Kanban não vale", () => {
    const tags = [
      { id: 1, name: "Google", kanban: 1 },
      { id: 2, name: "Google Ads", kanban: 0 },
      { id: 3, name: "ORIGEM | Meta", kanban: 0 },
      { id: 4, name: "Google - Campanha notebook", kanban: 0 }
    ];
    expect(acharEtiquetaDaPlataforma(tags, "google")?.id).toBe(2);
    expect(acharEtiquetaDaPlataforma(tags, "meta")?.id).toBe(3);
    expect(acharEtiquetaDaPlataforma([{ id: 9, name: "meta" }, ...tags], "meta")?.id).toBe(9);
    expect(acharEtiquetaDaPlataforma(tags, "tiktok")).toBeNull();
  });
});

describe("MarcarEtiquetasDeOrigem", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(TicketReferral.findAll).mockResolvedValue([]);
    m(TicketOrigin.findAll).mockResolvedValue([]);
    m(TicketTag.findAll).mockResolvedValue([]);
    m(TicketTag.bulkCreate).mockResolvedValue([]);
    m(TicketTag.destroy).mockResolvedValue(0);
  });

  it("frase 'Google' com referral da Meta: põe Meta, tira Google, e a campanha da regra entra", async () => {
    m(TicketReferral.findAll).mockResolvedValue([{ ticketId: 10 }]);
    m(TicketOrigin.findAll).mockResolvedValue([
      { ticketId: 10, plataforma: "google", campanha: "Troca de vidro", ruleId: 11 }
    ]);
    m(Tag.findAll).mockResolvedValue([
      { id: 398, name: "Meta", kanban: 0 },
      { id: 1476, name: "Google", kanban: 0 },
      { id: 700, name: "Troca de vidro", kanban: 0 }
    ]);
    await expect(MarcarEtiquetasDeOrigem([10], 9)).resolves.toBe(2);
    expect(TicketTag.destroy).toHaveBeenCalledWith({ where: { ticketId: 10, tagId: expect.anything() } });
    const removidas = m(TicketTag.destroy).mock.calls[0][0].where.tagId;
    expect(Object.getOwnPropertySymbols(removidas).map(s => removidas[s])[0]).toEqual([1476]);
    expect(TicketTag.bulkCreate).toHaveBeenCalledWith([
      { ticketId: 10, tagId: 398 },
      { ticketId: 10, tagId: 700 }
    ]);
    expect(Tag.create).not.toHaveBeenCalled();
  });

  it("cria a etiqueta da plataforma que a empresa não tem", async () => {
    m(TicketOrigin.findAll).mockResolvedValue([{ ticketId: 20, plataforma: "google", campanha: null, ruleId: null }]);
    m(Tag.findAll)
      .mockResolvedValueOnce([{ id: 5, name: "Orgânico", kanban: 0 }])
      .mockResolvedValueOnce([{ id: 5, name: "Orgânico", kanban: 0 }, { id: 801, name: "Google", kanban: 0 }]);
    m(Tag.create).mockResolvedValue({ id: 801 });
    await expect(MarcarEtiquetasDeOrigem([20], 52)).resolves.toBe(1);
    expect(Tag.create).toHaveBeenCalledWith({ name: "Google", color: "#EA4335", companyId: 52, kanban: 0 });
    expect(TicketTag.bulkCreate).toHaveBeenCalledWith([{ ticketId: 20, tagId: 801 }]);
  });

  it("corrida na criação: fica a etiqueta mais antiga e a nossa é apagada", async () => {
    m(TicketOrigin.findAll).mockResolvedValue([{ ticketId: 21, plataforma: "google", campanha: null, ruleId: null }]);
    m(Tag.findAll)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 800, name: "Google", kanban: 0 }, { id: 801, name: "google", kanban: 0 }]);
    m(Tag.create).mockResolvedValue({ id: 801 });
    m(Tag.destroy).mockResolvedValue(1);
    await MarcarEtiquetasDeOrigem([21], 52);
    expect(Tag.destroy).toHaveBeenCalledWith({ where: { id: 801 } });
    expect(TicketTag.bulkCreate).toHaveBeenCalledWith([{ ticketId: 21, tagId: 800 }]);
  });

  it("campanha do clique (sem regra) não vira etiqueta; não duplica quem já tem", async () => {
    m(TicketOrigin.findAll).mockResolvedValue([{ ticketId: 30, plataforma: "google", campanha: "camp-01", ruleId: null }]);
    m(Tag.findAll).mockResolvedValue([{ id: 2, name: "Google Ads", kanban: 0 }]);
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 30, tagId: 2 }]);
    await expect(MarcarEtiquetasDeOrigem([30], 60)).resolves.toBe(0);
    expect(TicketTag.bulkCreate).not.toHaveBeenCalled();
    expect(Tag.create).not.toHaveBeenCalled();
  });

  it("sem origem nenhuma não faz nada; nunca lança", async () => {
    await expect(MarcarEtiquetasDeOrigem([40], 9)).resolves.toBe(0);
    expect(Tag.findAll).not.toHaveBeenCalled();
    m(TicketReferral.findAll).mockRejectedValue(new Error("banco fora"));
    await expect(MarcarEtiquetasDeOrigem([40], 9)).resolves.toBe(0);
    await expect(MarcarEtiquetasDeOrigem([], 9)).resolves.toBe(0);
  });
});
