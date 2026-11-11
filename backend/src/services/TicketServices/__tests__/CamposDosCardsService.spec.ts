jest.mock("../../../models/TicketCustomField", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

import TicketCustomField from "../../../models/TicketCustomField";
import CamposDosCardsService from "../CamposDosCardsService";

const findAll = TicketCustomField.findAll as jest.Mock;

describe("CamposDosCardsService", () => {
  beforeEach(() => findAll.mockReset());

  it("escopa pela empresa e agrupa por card, com o valor inteiro", async () => {
    const longo = "x".repeat(500);
    findAll.mockResolvedValue([
      { ticketId: 1, name: "Modelo", value: "iPhone 11" },
      { ticketId: 1, name: "Resumo", value: longo },
      { ticketId: 2, name: "Modelo", value: null }
    ]);
    const r = await CamposDosCardsService(9, [1, 2]);
    expect(findAll.mock.calls[0][0].where.companyId).toBe(9);
    expect(r[1]).toEqual([
      { name: "Modelo", value: "iPhone 11" },
      { name: "Resumo", value: longo }
    ]);
    expect(r[2]).toEqual([{ name: "Modelo", value: "" }]);
  });

  it("ignora ids inválidos e repetidos, e não consulta sem ids", async () => {
    const r = await CamposDosCardsService(9, ["abc", -1, 0]);
    expect(r).toEqual({});
    expect(findAll).not.toHaveBeenCalled();
    findAll.mockResolvedValue([]);
    await CamposDosCardsService(9, [3, "3", 3]);
    expect(findAll.mock.calls[0][0].where.ticketId).toBeDefined();
  });

  it("consulta em lotes de 1.000", async () => {
    findAll.mockResolvedValue([]);
    const ids = Array.from({ length: 2500 }, (_, i) => i + 1);
    await CamposDosCardsService(9, ids);
    expect(findAll).toHaveBeenCalledTimes(3);
  });

  it("só esconde os marcadores que COMEÇAM com sublinhado literal", async () => {
    // Com o padrão "_%" (sem a barra) o banco excluiria TODO campo com nome:
    // foi o defeito do primeiro deploy, que devolvia a planilha sem campos.
    findAll.mockResolvedValue([]);
    await CamposDosCardsService(9, [1]);
    const filtro = findAll.mock.calls[0][0].where.name;
    const padrao = filtro[Object.getOwnPropertySymbols(filtro)[0]];
    expect(padrao).toBe("\\_%");
    expect(padrao.length).toBe(3);
  });

  it("corpo que não é lista não estoura", async () => {
    expect(await CamposDosCardsService(9, "1,2")).toEqual({});
  });
});
