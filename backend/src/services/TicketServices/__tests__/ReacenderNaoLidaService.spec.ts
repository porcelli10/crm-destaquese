jest.mock("../../../database", () => ({ __esModule: true, default: { query: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { update: jest.fn() } }));
jest.mock("../MarcarComoNaoLidoService", () => ({ contarNaoLidasDesdeNossaResposta: jest.fn() }));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));

import sequelize from "../../../database";
import Ticket from "../../../models/Ticket";
import { contarNaoLidasDesdeNossaResposta } from "../MarcarComoNaoLidoService";
import EmitTicketUpdate from "../EmitTicketUpdate";
import ReacenderNaoLidaService, { SQL_DOS_CANDIDATOS } from "../ReacenderNaoLidaService";
import { minutosParaReacender } from "../../../helpers/naoLidaAposVisualizar";

const query = (sequelize as any).query as jest.Mock;
const update = (Ticket as any).update as jest.Mock;
const contar = contarNaoLidasDesdeNossaResposta as jest.Mock;
const emitir = EmitTicketUpdate as unknown as jest.Mock;

describe("minutosParaReacender", () => {
  it("ausente vale 10, zero desliga, lixo cai no padrão", () => {
    expect(minutosParaReacender(undefined)).toBe(10);
    expect(minutosParaReacender("")).toBe(10);
    expect(minutosParaReacender("0")).toBe(0);
    expect(minutosParaReacender("30")).toBe(30);
    expect(minutosParaReacender("abc")).toBe(10);
    expect(minutosParaReacender("-5")).toBe(10);
    expect(minutosParaReacender("99999")).toBe(10);
  });
});

describe("ReacenderNaoLidaService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("o SQL só olha quem está esperando resposta e não usa ::", () => {
    expect(SQL_DOS_CANDIDATOS).toContain(`t."unreadMessages" = 0`);
    expect(SQL_DOS_CANDIDATOS).toContain(`t."lastMessageFromMe" = false`);
    expect(SQL_DOS_CANDIDATOS).toContain(`t.status IN ('open', 'pending')`);
    expect(SQL_DOS_CANDIDATOS).toContain(`t."isGroup" = false`);
    expect(SQL_DOS_CANDIDATOS).not.toMatch(/::/);
  });

  it("acende o badge com a contagem desde a nossa última resposta, sem mexer na ordem", async () => {
    const viewedAt = new Date("2026-11-18T15:00:00Z");
    query.mockResolvedValue([{ id: 7, companyId: 9, viewedAt }]);
    contar.mockResolvedValue(3);
    update.mockResolvedValue([1]);

    expect(await ReacenderNaoLidaService()).toBe(1);
    expect(update).toHaveBeenCalledWith(
      { unreadMessages: 3, viewedAt: null },
      expect.objectContaining({
        silent: true,
        where: expect.objectContaining({ id: 7, companyId: 9, unreadMessages: 0, viewedAt })
      })
    );
    expect(emitir).toHaveBeenCalledWith(7, 9);
  });

  it("pelo menos 1, e nada de socket se alguém respondeu no meio", async () => {
    query.mockResolvedValue([{ id: 7, companyId: 9, viewedAt: new Date() }]);
    contar.mockResolvedValue(0);
    update.mockResolvedValue([0]);

    expect(await ReacenderNaoLidaService()).toBe(0);
    expect(update.mock.calls[0][0].unreadMessages).toBe(1);
    expect(emitir).not.toHaveBeenCalled();
  });

  it("nunca lança", async () => {
    query.mockRejectedValue(new Error("banco fora"));
    await expect(ReacenderNaoLidaService()).resolves.toBe(0);
  });
});
