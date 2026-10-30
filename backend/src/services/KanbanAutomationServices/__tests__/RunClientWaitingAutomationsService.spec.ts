/*
 * Gatilho "Cliente sem resposta da equipe" (2026-10-30). O que importa: só a
 * automação com esse gatilho roda, só atendimento aceito entra na consulta,
 * "ok/obrigado" não dispara, e a execução vai com o evento próprio.
 */
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn() }
}));
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn(),
  parseJson: (v: any) => (typeof v === "string" ? JSON.parse(v) : v)
}));
jest.mock("../ExecuteAutomationActionsService", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../RunIdleAutomationsService", () => ({
  __esModule: true,
  default: jest.fn(),
  jaAlertou: jest.fn(async () => false)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import sequelize from "../../../database";
import KanbanAutomation from "../../../models/KanbanAutomation";
import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import { jaAlertou } from "../RunIdleAutomationsService";
import RunClientWaitingAutomationsService from "../RunClientWaitingAutomationsService";

const m = (x: unknown) => x as jest.Mock;

const automacao = (extra: any = {}) => ({
  id: 900,
  name: "Cliente sem resposta 10 min",
  companyId: 9,
  tagId: 612,
  tag: { id: 612, name: "3 - AGUARDANDO CLIENTE" },
  triggers: JSON.stringify([{ type: "client_waiting", minutes: 10 }]),
  actions: JSON.stringify([{ type: "return_to_agent" }]),
  alertaValidoDesde: new Date(Date.now() - 60 * 60 * 1000),
  updatedAt: new Date(),
  ...extra
});

const candidato = {
  ticketId: 216721,
  ultimaEntrada: new Date(Date.now() - 12 * 60 * 1000),
  ultimaSaida: new Date(Date.now() - 20 * 60 * 1000)
};

beforeEach(() => {
  jest.clearAllMocks();
  m(KanbanAutomation.findAll).mockResolvedValue([automacao()]);
});

describe("RunClientWaitingAutomationsService", () => {
  it("dispara com o evento próprio quando o cliente fez uma pergunta", async () => {
    m(sequelize.query)
      .mockResolvedValueOnce([candidato])
      .mockResolvedValueOnce([{ body: "Tem desconto à vista?", mediaType: "conversation" }]);

    await RunClientWaitingAutomationsService();

    expect(ExecuteAutomationActionsService).toHaveBeenCalledWith(
      [{ type: "return_to_agent" }],
      216721,
      9,
      expect.objectContaining({
        event: "client_waiting",
        coluna: "3 - AGUARDANDO CLIENTE",
        automationId: 900,
        prazo: "10 min"
      })
    );
  });

  it("a consulta só olha atendimento ACEITO, da coluna, sem histórico importado", async () => {
    m(sequelize.query).mockResolvedValueOnce([]);

    await RunClientWaitingAutomationsService();

    const [sql, opts] = m(sequelize.query).mock.calls[0];
    expect(sql).toMatch(/t\."status" = 'open'/);
    expect(sql).toMatch(/NOT m\."importedHistory"/);
    expect(sql).toMatch(/m\."companyId" = :companyId/);
    expect(sql).not.toMatch(/::/);
    expect(opts.replacements).toMatchObject({ tagId: 612, companyId: 9 });
  });

  it("'ok' e 'obrigado' não disparam", async () => {
    m(sequelize.query)
      .mockResolvedValueOnce([candidato])
      .mockResolvedValueOnce([{ body: "obrigado" }, { body: "ok" }]);

    await RunClientWaitingAutomationsService();

    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  it("a mesma fala do cliente não dispara duas vezes", async () => {
    m(jaAlertou).mockResolvedValueOnce(true);
    m(sequelize.query).mockResolvedValueOnce([candidato]);

    await RunClientWaitingAutomationsService();

    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  it("automação sem o gatilho não consulta nada", async () => {
    m(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: JSON.stringify([{ type: "on_enter" }]) })
    ]);

    await RunClientWaitingAutomationsService();

    expect(sequelize.query).not.toHaveBeenCalled();
  });

  it("minutos inválidos não disparam", async () => {
    m(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: JSON.stringify([{ type: "client_waiting", minutes: 0 }]) })
    ]);

    await RunClientWaitingAutomationsService();

    expect(sequelize.query).not.toHaveBeenCalled();
  });

  it("uma automação que falha não segura as outras", async () => {
    m(KanbanAutomation.findAll).mockResolvedValue([automacao(), automacao({ id: 901 })]);
    m(sequelize.query)
      .mockRejectedValueOnce(new Error("banco piscou"))
      .mockResolvedValueOnce([candidato])
      .mockResolvedValueOnce([{ body: "pode fazer", mediaType: "conversation" }]);

    await RunClientWaitingAutomationsService();

    expect(ExecuteAutomationActionsService).toHaveBeenCalledTimes(1);
  });
});
