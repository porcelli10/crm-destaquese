/*
 * O job de aviso das tarefas. O que estes testes travam:
 *
 * 1. **Marca `notifiedAt` ANTES de emitir, e de forma condicional** — é o que
 *    impede a mesma tarefa de apitar a cada minuto e o que serializa dois
 *    backends na mesma rodada (deploy start-first).
 * 2. **Emite na sala `user-<id>` do destinatário**, nunca no canal da
 *    empresa: o payload leva o nome do contato.
 * 3. **Sem destinatário, marca e não emite** — em vez de reprocessar para
 *    sempre uma tarefa cujos dois usuários foram apagados.
 */
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));
jest.mock("../../../models/Task", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import AvisarTarefasVencendoService from "../AvisarTarefasVencendoService";
import { getIO } from "../../../libs/socket";
import Task from "../../../models/Task";

const mock = (fn: any) => fn as jest.Mock;

const montarIO = () => {
  const enviados: any[] = [];
  const emit = jest.fn((evento: string, payload: any) => {
    enviados[enviados.length - 1].evento = evento;
    enviados[enviados.length - 1].payload = payload;
  });
  const to = jest.fn((sala: string) => {
    enviados.push({ sala, evento: null, payload: null });
    return { emit };
  });
  mock(getIO).mockReturnValue({ to });
  return enviados;
};

const tarefa = (extra: any = {}) => ({
  id: 10,
  companyId: 9,
  title: "Ligar para a Maria",
  description: null,
  dueAt: new Date("2026-09-21T14:00:00Z"),
  userId: 5,
  createdBy: 2,
  ticket: { id: 42, uuid: "u-42", contact: { id: 7, name: "Maria" } },
  contact: null,
  ...extra
});

beforeEach(() => jest.clearAllMocks());

describe("AvisarTarefasVencendoService", () => {
  it("marca notifiedAt condicionalmente ANTES de emitir, e emite só para o responsável", async () => {
    const enviados = montarIO();
    mock(Task.findAll).mockResolvedValue([tarefa()]);
    mock(Task.update).mockResolvedValue([1]);

    const agora = new Date("2026-09-21T14:00:30Z");
    const r = await AvisarTarefasVencendoService(agora);

    expect(r).toEqual({ avisadas: 1, semDestinatario: 0 });
    expect(mock(Task.update).mock.calls[0][0]).toEqual({ notifiedAt: agora });
    expect(mock(Task.update).mock.calls[0][1].where).toEqual({
      id: 10,
      notifiedAt: null
    });

    expect(enviados).toHaveLength(1);
    expect(enviados[0].sala).toBe("user-5");
    expect(enviados[0].evento).toBe("company-9-taskDue");
    expect(enviados[0].payload).toMatchObject({
      taskId: 10,
      title: "Ligar para a Maria",
      ticketId: 42,
      uuid: "u-42",
      contactName: "Maria"
    });
  });

  it("procura só pendente, não avisada e com notifyAt vencido", async () => {
    montarIO();
    mock(Task.findAll).mockResolvedValue([]);
    await AvisarTarefasVencendoService(new Date("2026-09-21T14:00:00Z"));
    const where = mock(Task.findAll).mock.calls[1][0].where;
    expect(where.status).toBe("pendente");
    expect(where.notifiedAt).toBeNull();
    expect(where.notifyAt).toBeDefined();
  });

  it("se outro processo marcou antes, não emite (a marcação afetou zero linhas)", async () => {
    const enviados = montarIO();
    mock(Task.findAll).mockResolvedValue([tarefa()]);
    mock(Task.update).mockResolvedValue([0]);

    const r = await AvisarTarefasVencendoService();
    expect(r.avisadas).toBe(0);
    expect(enviados).toHaveLength(0);
  });

  it("sem responsável cai em quem criou; sem os dois, marca e não emite", async () => {
    const enviados = montarIO();
    mock(Task.findAll).mockResolvedValue([
      tarefa({ id: 1, userId: null, createdBy: 2 }),
      tarefa({ id: 2, userId: null, createdBy: null })
    ]);
    mock(Task.update).mockResolvedValue([1]);

    const r = await AvisarTarefasVencendoService();
    expect(r).toEqual({ avisadas: 1, semDestinatario: 1 });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].sala).toBe("user-2");
    // As duas foram marcadas — a sem destinatário não volta na próxima rodada.
    expect(mock(Task.update)).toHaveBeenCalledTimes(2);
  });

  it("uma falha de socket não desfaz a marcação nem derruba a rodada", async () => {
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });
    mock(Task.findAll).mockResolvedValue([tarefa()]);
    mock(Task.update).mockResolvedValue([1]);

    await expect(AvisarTarefasVencendoService()).resolves.toEqual({
      avisadas: 0,
      semDestinatario: 0
    });
    expect(mock(Task.update)).toHaveBeenCalledTimes(1);
  });

  it("tarefa solta (sem ticket) usa o contato dela, e ticketId/uuid vão nulos", async () => {
    const enviados = montarIO();
    mock(Task.findAll).mockResolvedValue([
      tarefa({ ticket: null, contact: { id: 9, name: "Zé" } })
    ]);
    mock(Task.update).mockResolvedValue([1]);
    await AvisarTarefasVencendoService();
    expect(enviados[0].payload).toMatchObject({
      ticketId: null,
      uuid: null,
      contactName: "Zé"
    });
  });
});

describe("recorrente que ninguém concluiu", () => {
  it("anda para a ocorrência de hoje quando o aviso dela chega, e rearma o aviso", async () => {
    montarIO();
    const ontem17h = new Date("2026-10-29T20:00:00Z");
    const hoje17h = new Date("2026-10-30T20:00:00Z");
    mock(Task.findAll)
      .mockResolvedValueOnce([
        {
          id: 3,
          dueAt: ontem17h,
          remindMinutesBefore: 0,
          recurrence: { dias: [0, 1, 2, 3, 4, 5, 6], tipo: "semanal" }
        }
      ])
      .mockResolvedValueOnce([]);
    mock(Task.update).mockResolvedValue([1]);

    await AvisarTarefasVencendoService(hoje17h);

    const where = mock(Task.findAll).mock.calls[0][0].where;
    expect(where.status).toBe("pendente");
    expect(mock(Task.update).mock.calls[0][0]).toEqual({
      dueAt: hoje17h,
      notifyAt: hoje17h,
      notifiedAt: null
    });
    // Condicional ao prazo antigo: dois backends não andam a tarefa duas vezes.
    expect(mock(Task.update).mock.calls[0][1].where).toEqual({
      id: 3,
      dueAt: ontem17h
    });
  });

  it("antes da hora da próxima, não mexe", async () => {
    montarIO();
    mock(Task.findAll)
      .mockResolvedValueOnce([
        {
          id: 3,
          dueAt: new Date("2026-10-29T20:00:00Z"),
          remindMinutesBefore: 0,
          recurrence: { tipo: "semanal", dias: [0, 1, 2, 3, 4, 5, 6] }
        }
      ])
      .mockResolvedValueOnce([]);
    await AvisarTarefasVencendoService(new Date("2026-10-30T19:00:00Z"));
    expect(mock(Task.update)).not.toHaveBeenCalled();
  });
});
