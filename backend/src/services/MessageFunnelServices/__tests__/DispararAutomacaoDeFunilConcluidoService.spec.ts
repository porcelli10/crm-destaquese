/*
 * O gatilho "funil de mensagem concluído sem resposta": quando a execução
 * termina todos os passos, a conferência é AGENDADA para 4h depois (23/11/2026)
 * e só então, se o lead nunca respondeu e o card segue na coluna, as automações
 * da coluna rodam (ex: mover o card para "Perdido").
 */
import { Op } from "sequelize";

const messageFindOne = jest.fn();
const runFindByPk = jest.fn();
const ticketTagFindOne = jest.fn();
const queueAdd = jest.fn();
const runEnter = jest.fn();

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => messageFindOne(...a) }
}));
jest.mock("../../../models/MessageFunnelRun", () => ({
  __esModule: true,
  default: { findByPk: (...a: any[]) => runFindByPk(...a) }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => ticketTagFindOne(...a) }
}));
jest.mock("../../../libs/automacaoAdiadaQueue", () => ({
  __esModule: true,
  default: { add: (...a: any[]) => queueAdd(...a) }
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: (...a: any[]) => runEnter(...a)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import DispararAutomacaoDeFunilConcluidoService, {
  conferirFunilConcluido,
  CARENCIA_MS,
  EVENTO_FUNIL_SEM_RESPOSTA,
  JOB_FUNIL_CONCLUIDO
} from "../DispararAutomacaoDeFunilConcluidoService";

const execucao = (over: any = {}): any => ({
  id: 1,
  companyId: 7,
  ticketId: 42,
  tagId: 99,
  status: "concluido",
  startedAt: new Date("2026-11-19T10:00:00Z"),
  ...over
});

beforeEach(() => {
  [messageFindOne, runFindByPk, ticketTagFindOne, queueAdd, runEnter].forEach(f => f.mockReset());
  messageFindOne.mockResolvedValue(null);
  runFindByPk.mockResolvedValue(execucao());
  ticketTagFindOne.mockResolvedValue({ ticketId: 42 });
  queueAdd.mockResolvedValue({});
  runEnter.mockResolvedValue(undefined);
});

describe("ao concluir: agenda a conferência", () => {
  it("agenda para 4 horas depois, uma vez por execução, e NÃO roda a automação na hora", async () => {
    await DispararAutomacaoDeFunilConcluidoService(execucao());

    expect(CARENCIA_MS).toBe(4 * 60 * 60 * 1000);
    expect(queueAdd).toHaveBeenCalledWith(
      JOB_FUNIL_CONCLUIDO,
      { execucaoId: 1 },
      expect.objectContaining({ delay: CARENCIA_MS, jobId: "funil-concluido-1" })
    );
    expect(runEnter).not.toHaveBeenCalled();
    expect(messageFindOne).not.toHaveBeenCalled();
  });

  it("funil sem coluna (raia) não agenda nada", async () => {
    await DispararAutomacaoDeFunilConcluidoService(execucao({ tagId: null }));
    expect(queueAdd).not.toHaveBeenCalled();
  });

  it("nunca lança, mesmo se a fila falhar", async () => {
    queueAdd.mockRejectedValue(new Error("redis fora"));
    await expect(DispararAutomacaoDeFunilConcluidoService(execucao())).resolves.toBeUndefined();
  });
});

describe("passadas as 4h: confere e roda", () => {
  it("lead nunca respondeu e card na coluna: dispara a automação da coluna", async () => {
    await conferirFunilConcluido({ execucaoId: 1 });

    expect(runEnter).toHaveBeenCalledTimes(1);
    expect(runEnter).toHaveBeenCalledWith({
      ticketId: 42,
      tagId: 99,
      companyId: 7,
      event: EVENTO_FUNIL_SEM_RESPOSTA,
      actionUserId: null
    });
  });

  it("procura resposta do cliente DEPOIS do início da execução (inclui as 4h de espera)", async () => {
    await conferirFunilConcluido({ execucaoId: 1 });

    const where = messageFindOne.mock.calls[0][0].where;
    expect(where.ticketId).toBe(42);
    expect(where.fromMe).toBe(false);
    expect(where.createdAt).toEqual({ [Op.gt]: new Date("2026-11-19T10:00:00Z") });
  });

  it("NÃO dispara quando o lead respondeu (durante o funil ou na espera)", async () => {
    messageFindOne.mockResolvedValue({ id: 500 });
    await conferirFunilConcluido({ execucaoId: 1 });
    expect(runEnter).not.toHaveBeenCalled();
  });

  it("NÃO dispara quando o card saiu da coluna nas 4h", async () => {
    ticketTagFindOne.mockResolvedValue(null);
    await conferirFunilConcluido({ execucaoId: 1 });
    expect(runEnter).not.toHaveBeenCalled();
    expect(ticketTagFindOne.mock.calls[0][0].where).toEqual({ ticketId: 42, tagId: 99 });
  });

  it("NÃO dispara quando a execução sumiu ou não está concluída", async () => {
    runFindByPk.mockResolvedValue(null);
    await conferirFunilConcluido({ execucaoId: 1 });
    runFindByPk.mockResolvedValue(execucao({ status: "parado" }));
    await conferirFunilConcluido({ execucaoId: 1 });
    expect(runEnter).not.toHaveBeenCalled();
  });

  it("nunca lança, mesmo se a automação falhar", async () => {
    runEnter.mockRejectedValue(new Error("boom"));
    await expect(conferirFunilConcluido({ execucaoId: 1 })).resolves.toBeUndefined();
  });
});
