/*
 * A fiação do gatilho por TEMPO.
 *
 * A matemática da janela está em `prazoDaColuna.spec`; o que estes testes
 * protegem é o que liga aquela regra ao banco — e quase tudo aqui falha em
 * SILÊNCIO: o alerta que não sai não dá erro em lugar nenhum, e o que sai
 * duas vezes só aparece como reclamação de quem recebeu.
 */
const consultas: any[] = [];

jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: {
    findAll: jest.fn(async (opcoes: any) => {
      consultas.push(opcoes);
      return [];
    }),
    findOne: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn()
  }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  pipelinePadrao: jest.fn(async () => ({ id: 3 })),
  raiaDoFunil: jest.fn(async () => ({ pipelineId: 3, nome: "Em aberto" }))
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/TicketCustomField", () => ({
  __esModule: true,
  default: { findOne: jest.fn(async () => null), create: jest.fn(), update: jest.fn() }
}));
jest.mock("../ExecuteAutomationActionsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn(),
  parseJson: (v: any) => (typeof v === "string" ? JSON.parse(v) : v)
}));
jest.mock("../AdiarParaExpedienteService", () => ({
  adiarParaExpediente: jest.fn(async () => false)
}));

import RunIdleAutomationsService from "../RunIdleAutomationsService";
import KanbanAutomation from "../../../models/KanbanAutomation";
import TicketTag from "../../../models/TicketTag";
import TicketCustomField from "../../../models/TicketCustomField";
import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";
import Ticket from "../../../models/Ticket";

const mock = (fn: any) => fn as jest.Mock;

const automacao = (extra: any = {}) => ({
  id: 7,
  companyId: 21,
  tagId: 260,
  name: "SLA do orçamento",
  triggers: [{ type: "idle_column", minutes: 120 }],
  actions: [{ type: "notify", userIds: [52], central: true }],
  alertaValidoDesde: new Date("2026-09-25T17:00:00.000Z"),
  updatedAt: new Date("2026-09-25T17:00:00.000Z"),
  tag: { id: 260, name: "Orçamento" },
  ...extra
});

const cardNaColuna = (entrouEm: string) => ({
  ticketId: 42,
  createdAt: new Date(entrouEm),
  ticket: { id: 42, companyId: 21, updatedAt: new Date() }
});

beforeEach(() => {
  jest.clearAllMocks();
  consultas.length = 0;
  mock(TicketTag.findAll).mockImplementation(async (opcoes: any) => {
    consultas.push(opcoes);
    return [];
  });
  mock(TicketCustomField.findOne).mockResolvedValue(null);
});

describe("o recorte da consulta", () => {
  it("corta pela ENTRADA NA COLUNA, com as duas pontas da janela", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);

    await RunIdleAutomationsService();

    const where = consultas[0].where;
    expect(where.tagId).toBe(260);
    // as duas pontas existem: sem a de baixo, o passivo inteiro alertaria
    const chaves = Object.getOwnPropertySymbols(where.createdAt).map(String);
    expect(chaves).toHaveLength(2);
  });

  /*
   * `required: true` no include. Sem ele o JOIN vira LEFT e a consulta devolve
   * linha de card que não existe mais — a mesma armadilha já anotada no
   * `AgenteTravadoPelaColunaService`, onde o LEFT devolvia o quadro inteiro.
   */
  it("o include do ticket é OBRIGATÓRIO e escopado pela empresa", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);

    await RunIdleAutomationsService();

    const inc = consultas[0].include[0];
    expect(inc.required).toBe(true);
    expect(inc.where.companyId).toBe(21);
    expect(inc.where.isGroup).toBe(false);
  });

  /*
   * O card de atendimento ENCERRADO conta — e este teste existe porque a
   * primeira versão o excluía, copiando o retroativo. O primeiro teste real
   * caiu nisso: o card movido para a coluna Suporte era `closed` e o alerta
   * nunca saía. Medido: 1.580 dos 3.216 cards em coluna do Kanban (49%) estão
   * fechados, e foram 434 dos 1.126 que entraram em coluna em 7 dias — o lead
   * criado pela API e pela roleta NASCE fechado.
   *
   * Quem torna isso seguro é a janela, não o status.
   */
  it("NÃO filtra por status: o card fechado é um card", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);

    await RunIdleAutomationsService();

    expect(consultas[0].include[0].where.status).toBeUndefined();
  });

  it("tem teto por rodada — são popups na tela de uma pessoa", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);

    await RunIdleAutomationsService();

    expect(consultas[0].limit).toBeGreaterThan(0);
    expect(consultas[0].limit).toBeLessThanOrEqual(50);
  });

  /*
   * "Sem Interação" continua medindo a CONVERSA (`Ticket.updatedAt`). Os dois
   * gatilhos mediam isto até 2026-09-25, e o rótulo "Tempo na Coluna" mentia.
   */
  it("o gatilho de inatividade corta pelo updatedAt do TICKET", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: [{ type: "no_interaction", minutes: 120 }] })
    ]);

    await RunIdleAutomationsService();

    expect(consultas[0].where.createdAt).toBeUndefined();
    expect(consultas[0].include[0].where.updatedAt).toBeDefined();
    /*
     * E ali o encerrado FICA DE FORA, ao contrário do tempo na coluna: este
     * gatilho fala da CONVERSA, e ele não tem janela — incluir fechados faria
     * a primeira rodada alcançar os 1.580 cards parados de uma vez.
     */
    expect(consultas[0].include[0].where.status).toBeDefined();
  });

  /*
   * "Incluir atendimentos finalizados" (2026-11-27): coluna de cadência perdia
   * o lead que respondeu e teve a conversa finalizada. Com a opção, o fechado
   * entra — mas só o que completa o prazo DEPOIS de a regra valer, senão a
   * primeira rodada alcançaria o passivo inteiro.
   */
  it("includeClosed: o finalizado entra, com piso na janela da regra", async () => {
    const valeDesde = new Date("2026-11-27T20:00:00.000Z");
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({
        alertaValidoDesde: valeDesde,
        triggers: [{ type: "no_interaction", minutes: 50400, includeClosed: true }]
      })
    ]);

    await RunIdleAutomationsService();

    const where = consultas[0].include[0].where;
    expect(where.status).toBeUndefined(); // o status agora mora em cada ramo
    expect(where.isGroup).toBe(false);
    const ramos = where[Object.getOwnPropertySymbols(where).find(sim => String(sim) === "Symbol(or)") as symbol];
    expect(ramos).toHaveLength(2);
    const [andando, fechado] = ramos;
    expect(andando.status).toBeDefined();
    expect(fechado.status).toBe("closed");
    const pontas = Object.getOwnPropertySymbols(fechado.updatedAt).map(String);
    expect(pontas).toEqual(expect.arrayContaining(["Symbol(lt)", "Symbol(gte)"]));
    const piso = fechado.updatedAt[Object.getOwnPropertySymbols(fechado.updatedAt).find(sim => String(sim) === "Symbol(gte)") as symbol];
    // prazo de 35 dias: só entra o fechado cuja última interação é de até 35 dias ANTES de a regra valer
    expect(new Date(piso).toISOString()).toBe(new Date(valeDesde.getTime() - 50400 * 60000).toISOString());
    // quem está em andamento não ganha piso: continua como sempre
    expect(Object.getOwnPropertySymbols(andando.updatedAt).map(String)).toEqual(["Symbol(lt)"]);
  });

  it("includeClosed só com true explícito; sem ele a consulta é a de sempre", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: [{ type: "no_interaction", minutes: 120, includeClosed: "true" }] })
    ]);

    await RunIdleAutomationsService();

    const where = consultas[0].include[0].where;
    expect(where.status).toBeDefined();
    expect(Object.getOwnPropertySymbols(where).map(String)).not.toContain("Symbol(or)");
  });

  it("includeClosed: o finalizado parado dispara a ação, uma vez por período de inatividade", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: [{ type: "no_interaction", minutes: 120, includeClosed: true }] })
    ]);
    mock(TicketTag.findAll).mockImplementation(async (opcoes: any) => {
      consultas.push(opcoes);
      return [{ ticket: { id: 55, companyId: 21, status: "closed", updatedAt: new Date("2026-11-01T00:00:00.000Z") } }];
    });

    await RunIdleAutomationsService();

    expect(mock(ExecuteAutomationActionsService)).toHaveBeenCalledWith(
      expect.any(Array),
      55,
      21,
      expect.objectContaining({ event: "idle" })
    );

    // já marcado DEPOIS da última interação: não repete enquanto o atendimento não tiver movimento novo
    mock(ExecuteAutomationActionsService).mockClear();
    mock(TicketCustomField.findOne).mockResolvedValue({ value: "2026-11-20T00:00:00.000Z", update: jest.fn() });
    await RunIdleAutomationsService();
    expect(mock(ExecuteAutomationActionsService)).not.toHaveBeenCalled();
  });
});

describe("o que NÃO dispara", () => {
  it("prazo ausente ou curto demais: a automação é pulada", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ triggers: [{ type: "idle_column" }] }),
      automacao({ id: 8, triggers: [{ type: "idle_column", minutes: 1 }] })
    ]);

    await RunIdleAutomationsService();

    expect(mock(TicketTag.findAll)).not.toHaveBeenCalled();
    expect(mock(ExecuteAutomationActionsService)).not.toHaveBeenCalled();
  });

  it("automação sem ação nenhuma não consulta nada", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao({ actions: [] })]);

    await RunIdleAutomationsService();

    expect(mock(TicketTag.findAll)).not.toHaveBeenCalled();
  });

  /*
   * A raia "Em aberto" não tem linha em `TicketTags` — não existe carimbo de
   * entrada para medir. O gatilho por tempo simplesmente não se aplica a ela.
   */
  it("a raia (sem tagId) é pulada no Tempo na Coluna", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ tagId: null, pipelineId: 3 })
    ]);

    await RunIdleAutomationsService();

    expect(mock(TicketTag.findAll)).not.toHaveBeenCalled();
    expect(mock(Ticket.findAll)).not.toHaveBeenCalled();
  });

  it("Sem Interação na raia procura os atendimentos do funil sem coluna", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({
        tagId: null,
        pipelineId: 3,
        tag: null,
        triggers: [{ type: "no_interaction", minutes: 2880 }]
      })
    ]);
    mock(Ticket.findAll).mockResolvedValueOnce([{ id: 77, updatedAt: new Date(0) }]);

    await RunIdleAutomationsService();

    const where = mock(Ticket.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(21);
    expect(where.importedHistory).toBe(false);
    expect(where.isGroup).toBe(false);
    expect(mock(TicketTag.findAll)).not.toHaveBeenCalled();
    expect(mock(ExecuteAutomationActionsService)).toHaveBeenCalledWith(
      expect.any(Array),
      77,
      21,
      expect.objectContaining({ coluna: "Em aberto", event: "idle" })
    );
  });
});

describe("o marcador: uma vez por ENTRADA na coluna", () => {
  const comCard = (entrouEm: string) => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);
    mock(TicketTag.findAll).mockImplementation(async (opcoes: any) => {
      consultas.push(opcoes);
      return [cardNaColuna(entrouEm)];
    });
  };

  it("dispara quando não há marca", async () => {
    comCard("2026-09-25T15:30:00.000Z");

    await RunIdleAutomationsService();

    expect(mock(ExecuteAutomationActionsService)).toHaveBeenCalledTimes(1);
    // guarda QUAL entrada foi alertada, não a hora do alerta
    expect(mock(TicketCustomField.create).mock.calls[0][0].value).toBe(
      "2026-09-25T15:30:00.000Z"
    );
  });

  it("não repete na mesma entrada", async () => {
    comCard("2026-09-25T15:30:00.000Z");
    mock(TicketCustomField.findOne).mockResolvedValue({
      value: "2026-09-25T15:30:00.000Z",
      update: jest.fn()
    });

    await RunIdleAutomationsService();

    expect(mock(ExecuteAutomationActionsService)).not.toHaveBeenCalled();
  });

  /*
   * Card que SAI da coluna e VOLTA ganha um `createdAt` novo, e volta a poder
   * alertar. A régua anterior comparava com `Ticket.updatedAt`: nela qualquer
   * mensagem do cliente fazia o alerta sair de novo — num card parado numa
   * etapa, exatamente o que mais recebe mensagem.
   */
  it("dispara de novo quando o card voltou para a coluna", async () => {
    comCard("2026-09-25T16:00:00.000Z");
    const update = jest.fn();
    mock(TicketCustomField.findOne).mockResolvedValue({
      value: "2026-09-20T10:00:00.000Z",
      update
    });

    await RunIdleAutomationsService();

    expect(mock(ExecuteAutomationActionsService)).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ value: "2026-09-25T16:00:00.000Z" });
  });
});

describe("o que o executor recebe", () => {
  it("leva o prazo por extenso, a coluna e os ids do registro", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([automacao()]);
    mock(TicketTag.findAll).mockImplementation(async (opcoes: any) => {
      consultas.push(opcoes);
      return [cardNaColuna("2026-09-25T15:30:00.000Z")];
    });

    await RunIdleAutomationsService();

    const origem = mock(ExecuteAutomationActionsService).mock.calls[0][3];
    // é isto que faz o alerta dizer "há 2 horas em Orçamento"
    expect(origem.prazo).toBe("2 horas");
    expect(origem.coluna).toBe("Orçamento");
    // sem estes três a execução não entra na gaveta — e é lá que se responde
    // "por que este cliente recebeu isso?"
    expect(origem.automationId).toBe(7);
    expect(origem.tagId).toBe(260);
    expect(origem.event).toBe("idle");
  });

  it("uma automação que falha não derruba a seguinte", async () => {
    mock(KanbanAutomation.findAll).mockResolvedValue([
      automacao({ id: 1 }),
      automacao({ id: 2 })
    ]);
    mock(TicketTag.findAll)
      .mockRejectedValueOnce(new Error("banco fora"))
      .mockImplementation(async () => []);

    await expect(RunIdleAutomationsService()).resolves.toBeUndefined();
    expect(mock(TicketTag.findAll)).toHaveBeenCalledTimes(2);
  });
});
