jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn().mockResolvedValue([]) }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findAll: jest.fn().mockResolvedValue([]) }
}));

import sequelize from "../../../database";
import User from "../../../models/User";
import AvisosDeCardsDaEmpresaService, {
  CardsParadosComDonoService,
  DestinosDoFunilService
} from "../LembreteDeCardsService";
import { CardsParadosDoKanbanService } from "../ColunasParadasDoKanbanService";
import { MAX_CARDS_NO_AVISO } from "../../../helpers/lembreteDoKanban";

const query = sequelize.query as unknown as jest.Mock;
const AGORA = Date.parse("2026-11-20T20:00:00Z");

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue([]);
  (User.findAll as jest.Mock).mockClear();
});

describe("CardsParadosComDonoService (a string que chega ao driver)", () => {
  it("escopa pela empresa, usa a MESMA régua do resumo e não usa `::`", async () => {
    await CardsParadosComDonoService(9, 7, AGORA, [12]);
    const [sql, opts] = query.mock.calls[0];
    await CardsParadosDoKanbanService(9, 7, AGORA, [12]);
    const [sqlDoDestaque] = query.mock.calls[1];
    const recorte = (s: string) => s.slice(s.indexOf("WHERE tg."), s.indexOf(`NOT IN (:ignoradas)`));

    expect(recorte(sql)).toBe(recorte(sqlDoDestaque));
    expect(sql).toContain(`tg."companyId" = :companyId`);
    expect(sql).toContain(`t."companyId" = :companyId`);
    expect(sql).not.toMatch(/::/);
    expect(opts.replacements.companyId).toBe(9);
    expect(opts.replacements.limite.toISOString()).toBe("2026-11-13T20:00:00.000Z");
    expect(opts.replacements.ignoradas).toEqual([12]);
  });

  it("tira o card em 'ainda negociando' vigente e corta em N por dono", async () => {
    await CardsParadosComDonoService(9, 7, AGORA);
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toContain(`e."type" = 'snoozed'`);
    expect(sql).toContain(`e."until" > :agora`);
    expect(sql).toContain(`PARTITION BY COALESCE(t."userId", 0)`);
    expect(sql).toContain(`x."ordem" <= :max`);
    expect(opts.replacements.max).toBe(MAX_CARDS_NO_AVISO);
    expect(opts.replacements.agora.getTime()).toBe(AGORA);
  });

  it("tira o card marcado 'não fazer nada' enquanto ele estiver na mesma coluna", async () => {
    await CardsParadosComDonoService(9, 7, AGORA);
    const [sql] = query.mock.calls[0];
    // Vale só o `ignored` gravado DEPOIS de o card entrar na coluna atual:
    // mudou de coluna, o TicketTags é novo e o card volta a contar.
    expect(sql).toContain(`e."type" = 'ignored' AND e."createdAt" >= tt."createdAt"`);
    expect(sql).not.toMatch(/::/);
  });
});

describe("DestinosDoFunilService", () => {
  it("escopa pela empresa, só colunas do Kanban, perda antes de fechamento, sem `::`", async () => {
    query.mockResolvedValue([
      { tagId: 1, nome: "Agendado", pipelineId: 1, papel: "scheduled" },
      { tagId: 2, nome: "Em negociação", pipelineId: 1, papel: null }
    ]);
    const destinos = await DestinosDoFunilService(9);
    const [sql, opts] = query.mock.calls[0];
    expect(sql).toContain(`tg."companyId" = :companyId`);
    expect(sql).toContain(`tg."kanban" = 1`);
    expect(sql.indexOf(`THEN 'lost'`)).toBeLessThan(sql.indexOf(`THEN 'closed'`));
    expect(sql).not.toMatch(/::/);
    expect(opts.replacements).toEqual({ companyId: 9 });
    // coluna sem papel de destino não vira botão
    expect(destinos).toEqual([
      { tagId: 1, nome: "Agendado", pipelineId: 1, papel: "scheduled" }
    ]);
  });
});

describe("AvisosDeCardsDaEmpresaService", () => {
  it("sem card parado, mapa vazio e nenhuma outra consulta", async () => {
    const avisos = await AvisosDeCardsDaEmpresaService({ companyId: 9, agora: AGORA });
    expect(avisos.size).toBe(0);
    expect(query).toHaveBeenCalledTimes(1);
    expect(User.findAll).not.toHaveBeenCalled();
  });

  it("com card parado, monta o aviso de quem é dono (limiar e ignoradas da empresa)", async () => {
    query
      .mockResolvedValueOnce([
        {
          ticketId: 5,
          uuid: "u-5",
          userId: 10,
          nome: "Maria",
          numero: "5511999990000",
          tagId: 100,
          coluna: "Orçamento",
          pipelineId: 1,
          entrouEm: new Date(AGORA - 10 * 86400000),
          total: 1
        }
      ])
      .mockResolvedValueOnce([{ tagId: 101, nome: "Agendado", pipelineId: 1, papel: "scheduled" }]);
    (User.findAll as jest.Mock).mockResolvedValueOnce([
      { id: 10, name: "Ana", profile: "user" }
    ]);

    const avisos = await AvisosDeCardsDaEmpresaService({
      companyId: 9,
      limiarBruto: "10",
      ignoradasBruto: "[40]",
      agora: AGORA
    });

    expect(query.mock.calls[0][1].replacements.limite.toISOString()).toBe("2026-11-10T20:00:00.000Z");
    expect(query.mock.calls[0][1].replacements.ignoradas).toEqual([40]);
    expect(User.findAll).toHaveBeenCalledWith({
      where: { companyId: 9 },
      attributes: ["id", "name", "profile"]
    });
    expect(avisos.get(10)!.cards[0].ticketId).toBe(5);
    expect(avisos.get(10)!.cards[0].destinos.scheduled).toEqual([{ tagId: 101, nome: "Agendado" }]);
  });
});
