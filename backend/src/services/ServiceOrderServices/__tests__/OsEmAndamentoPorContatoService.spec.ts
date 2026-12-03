jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

import { Op } from "sequelize";

import OsEmAndamentoPorContatoService from "../OsEmAndamentoPorContatoService";
import ServiceOrder from "../../../models/ServiceOrder";
import { STATUS_QUE_ENCERRAM, osEstaEmAndamento } from "../serviceOrderStatus";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 19;

const os = (extra: any) => ({
  id: 1,
  number: 1,
  status: "aberto",
  contactId: 100,
  equipmentType: "Notebook",
  brand: "Lenovo",
  model: "IdeaPad",
  totalValue: "450.00",
  deliveryForecast: null,
  createdAt: new Date("2026-09-16T12:00:00Z"),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(ServiceOrder.findAll).mockResolvedValue([]);
});

describe("OsEmAndamentoPorContatoService", () => {
  it("sem contatos não consulta nada", async () => {
    const r = await OsEmAndamentoPorContatoService(EMPRESA, []);

    expect(r.size).toBe(0);
    expect(ServiceOrder.findAll).not.toHaveBeenCalled();
  });

  it("descarta ids que não são inteiros positivos e deduplica", async () => {
    await OsEmAndamentoPorContatoService(EMPRESA, [
      100,
      100,
      0,
      -1,
      NaN as any,
      "7" as any
    ]);

    const where = mock(ServiceOrder.findAll).mock.calls[0][0].where;
    expect(where.contactId).toEqual({ [Op.in]: [100] });
  });

  /*
   * A régua é UMA: a mesma constante que a automação usa para recusar uma
   * segunda O.S. no atendimento. Se alguém reescrever a lista aqui, este
   * teste é o que acusa.
   */
  it("filtra pela empresa e por STATUS_QUE_ENCERRAM, a régua única", async () => {
    await OsEmAndamentoPorContatoService(EMPRESA, [100]);

    const where = mock(ServiceOrder.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
    expect(where.status).toEqual({ [Op.notIn]: STATUS_QUE_ENCERRAM });
    expect(STATUS_QUE_ENCERRAM).toEqual(["concluido", "reprovado", "sem_reparo"]);
    expect(osEstaEmAndamento("garantia")).toBe(true);
    expect(osEstaEmAndamento("concluido")).toBe(false);
  });

  it("fica com a O.S. mais recente e conta as outras", async () => {
    // A consulta vem por número decrescente; a primeira de cada contato vence.
    mock(ServiceOrder.findAll).mockResolvedValue([
      os({ id: 9, number: 12, status: "orcamento", contactId: 100 }),
      os({ id: 5, number: 7, status: "aberto", contactId: 100 }),
      os({ id: 3, number: 3, status: "garantia", contactId: 200 })
    ]);

    const r = await OsEmAndamentoPorContatoService(EMPRESA, [100, 200, 300]);

    expect(r.get(100)).toMatchObject({
      id: 9,
      number: 12,
      status: "orcamento",
      emAndamento: 2
    });
    expect(r.get(200)).toMatchObject({ id: 3, emAndamento: 1 });
    expect(r.has(300)).toBe(false);
  });

  it("devolve um RESUMO por inclusão, sem campos internos", async () => {
    mock(ServiceOrder.findAll).mockResolvedValue([
      os({ internalNotes: "recado entre técnicos", devicePassword: "1234" })
    ]);

    const r = await OsEmAndamentoPorContatoService(EMPRESA, [100]);
    const resumo: any = r.get(100);

    expect(Object.keys(resumo).sort()).toEqual(
      [
        "brand",
        "createdAt",
        "deliveryForecast",
        "emAndamento",
        "equipmentType",
        "id",
        "model",
        "number",
        "situacao",
        "status",
        "totalValue"
      ].sort()
    );
    expect(resumo.totalValue).toBe(450);
  });

  it("pede só as colunas do resumo ao banco", async () => {
    await OsEmAndamentoPorContatoService(EMPRESA, [100]);

    const { attributes } = mock(ServiceOrder.findAll).mock.calls[0][0];
    expect(attributes).not.toContain("internalNotes");
    expect(attributes).not.toContain("devicePassword");
    expect(attributes).toContain("contactId");
  });
});
