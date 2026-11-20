/*
 * O gatilho "funil de mensagem concluído sem resposta": quando a execução
 * termina todos os passos e o lead NUNCA respondeu, dispara as automações da
 * coluna (ex: mover o card para "Sem retorno").
 */
import { Op } from "sequelize";

const messageFindOne = jest.fn();
const runEnter = jest.fn();

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => messageFindOne(...a) }
}));

jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: (...a: any[]) => runEnter(...a)
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import DispararAutomacaoDeFunilConcluidoService, {
  EVENTO_FUNIL_SEM_RESPOSTA
} from "../DispararAutomacaoDeFunilConcluidoService";

const execucao = (over: any = {}): any => ({
  id: 1,
  companyId: 7,
  ticketId: 42,
  tagId: 99,
  startedAt: new Date("2026-11-19T10:00:00Z"),
  ...over
});

beforeEach(() => {
  messageFindOne.mockReset();
  runEnter.mockReset();
  messageFindOne.mockResolvedValue(null);
  runEnter.mockResolvedValue(undefined);
});

describe("DispararAutomacaoDeFunilConcluidoService", () => {
  it("dispara a automação da coluna quando o lead nunca respondeu", async () => {
    await DispararAutomacaoDeFunilConcluidoService(execucao());

    expect(runEnter).toHaveBeenCalledTimes(1);
    expect(runEnter).toHaveBeenCalledWith({
      ticketId: 42,
      tagId: 99,
      companyId: 7,
      event: EVENTO_FUNIL_SEM_RESPOSTA,
      actionUserId: null
    });
  });

  it("NÃO dispara quando o lead respondeu durante o funil", async () => {
    messageFindOne.mockResolvedValue({ id: 500 });

    await DispararAutomacaoDeFunilConcluidoService(execucao());

    expect(runEnter).not.toHaveBeenCalled();
  });

  it("procura resposta do cliente DEPOIS do início da execução", async () => {
    await DispararAutomacaoDeFunilConcluidoService(execucao());

    const where = messageFindOne.mock.calls[0][0].where;
    expect(where.ticketId).toBe(42);
    expect(where.fromMe).toBe(false);
    expect(where.createdAt).toEqual({
      [Op.gt]: new Date("2026-11-19T10:00:00Z")
    });
  });

  it("NÃO dispara (nem consulta) quando o funil não tem coluna (raia)", async () => {
    await DispararAutomacaoDeFunilConcluidoService(execucao({ tagId: null }));

    expect(messageFindOne).not.toHaveBeenCalled();
    expect(runEnter).not.toHaveBeenCalled();
  });

  it("nunca lança, mesmo se a automação falhar", async () => {
    runEnter.mockRejectedValue(new Error("boom"));

    await expect(
      DispararAutomacaoDeFunilConcluidoService(execucao())
    ).resolves.toBeUndefined();
  });
});
