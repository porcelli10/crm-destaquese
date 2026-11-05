jest.mock("../../../database", () => ({ __esModule: true, default: { query: jest.fn() } }));

import sequelize from "../../../database";
import { AniversariantesDoDiaService } from "../AniversariantesDoDiaService";

const query = sequelize.query as unknown as jest.Mock;
const HOJE = new Date("2026-11-06T15:00:00Z");

beforeEach(() => jest.clearAllMocks());

describe("AniversariantesDoDiaService", () => {
  it("junta contatos e O.S. sem contato, uma linha por cliente de balcão", async () => {
    query
      .mockResolvedValueOnce([
        { id: 5, name: "Ana", number: "5592999", birthDate: "1990-11-06", lastBirthdayGreetingAt: null, ticketUuid: "u1", serviceOrderId: null, serviceOrderNumber: null }
      ])
      .mockResolvedValueOnce([
        { id: 30, number: 12, customerName: "Bia", customerPhone: "(92) 98888-1111", customerBirthDate: "2000-11-06" },
        { id: 20, number: 8, customerName: "Bia", customerPhone: "92988881111", customerBirthDate: "2000-11-06" }
      ]);

    const r = await AniversariantesDoDiaService(9, HOJE);
    expect(r.dia).toBe("2026-11-06");
    expect(r.total).toBe(2);
    expect(r.aniversariantes[0]).toMatchObject({ tipo: "contato", nome: "Ana", idade: "36", ticketUuid: "u1" });
    expect(r.aniversariantes[1]).toMatchObject({ tipo: "os", nome: "Bia", serviceOrderId: 30, idade: "26" });
  });

  it("a empresa vai nas duas consultas, e a O.S. com contato fica de fora", async () => {
    query.mockResolvedValue([]);
    await AniversariantesDoDiaService(9, HOJE);
    expect(query).toHaveBeenCalledTimes(2);
    query.mock.calls.forEach(([, opts]) => {
      expect(opts.replacements).toMatchObject({ companyId: 9, mes: 11, dia: 6 });
    });
    expect(query.mock.calls[1][0]).toContain('so."contactId" IS NULL');
    expect(query.mock.calls[0][0]).toContain('t."companyId" = :companyId');
  });
});
