jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../libs/automacaoAdiadaQueue", () => ({
  __esModule: true,
  default: { add: jest.fn() }
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn()
}));
jest.mock("../ExecuteAutomationActionsService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ExecutarAutomacaoAdiadaService, {
  adiarParaExpediente,
  cardAindaNaColuna,
  JOB_ADIADO
} from "../AdiarParaExpedienteService";
import Company from "../../../models/Company";
import KanbanAutomation from "../../../models/KanbanAutomation";
import TicketTag from "../../../models/TicketTag";
import automacaoAdiadaQueue from "../../../libs/automacaoAdiadaQueue";
import ExecuteAutomationActionsService from "../ExecuteAutomationActionsService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

const COMERCIAL = [
  { weekdayEn: "monday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "tuesday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "wednesday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "thursday", startTime: "09:00", endTime: "18:00" },
  { weekdayEn: "friday", startTime: "09:00", endTime: "18:00" }
];

const automacao = (extra: any = {}): any => ({
  id: 7,
  companyId: EMPRESA,
  tagId: 250,
  pipelineId: null,
  active: true,
  name: "Aparelhos",
  tag: { id: 250, name: "Aparelhos" },
  triggers: JSON.stringify([{ type: "on_enter" }]),
  actions: JSON.stringify([{ type: "template", templateName: "x" }]),
  settings: JSON.stringify({ respectBusinessHours: true }),
  ...extra
});

// Sexta 2026-09-18, 21:00 no Brasil — loja fechada.
const SEXTA_21H = Date.parse("2026-09-18T21:00:00-03:00");
const SEXTA_14H = Date.parse("2026-09-18T14:00:00-03:00");

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, "now").mockReturnValue(SEXTA_21H);
  mock(Company.findByPk).mockResolvedValue({ id: EMPRESA, schedules: COMERCIAL });
  mock(automacaoAdiadaQueue.add).mockResolvedValue({ id: "job" });
  mock(KanbanAutomation.findOne).mockResolvedValue(automacao());
  mock(TicketTag.findOne).mockResolvedValue({ ticketId: 42, tagId: 250 });
  mock(ExecuteAutomationActionsService).mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("adiarParaExpediente", () => {
  it("automação que não pede para respeitar o expediente roda agora", async () => {
    const adiou = await adiarParaExpediente({
      auto: automacao({ settings: null }),
      ticketId: 42,
      companyId: EMPRESA,
      event: "on_enter"
    });

    expect(adiou).toBe(false);
    expect(automacaoAdiadaQueue.add).not.toHaveBeenCalled();
    expect(Company.findByPk).not.toHaveBeenCalled();
  });

  it("dentro do expediente roda agora", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);

    const adiou = await adiarParaExpediente({
      auto: automacao(),
      ticketId: 42,
      companyId: EMPRESA,
      event: "on_enter"
    });

    expect(adiou).toBe(false);
    expect(automacaoAdiadaQueue.add).not.toHaveBeenCalled();
  });

  it("fora do expediente vai para a fila com o atraso até a próxima abertura", async () => {
    const adiou = await adiarParaExpediente({
      auto: automacao(),
      ticketId: 42,
      companyId: EMPRESA,
      event: "on_enter",
      actionUserId: 55
    });

    expect(adiou).toBe(true);
    const [nome, dados, opcoes] = mock(automacaoAdiadaQueue.add).mock.calls[0];
    expect(nome).toBe(JOB_ADIADO);
    expect(dados).toMatchObject({
      automationId: 7,
      ticketId: 42,
      companyId: EMPRESA,
      event: "on_enter",
      actionUserId: 55
    });
    // Sexta 21h → segunda 09h: 60 horas.
    expect(opcoes.delay).toBe(60 * 60 * 60 * 1000);
  });

  // Em 2026-09-18 nenhuma das 40 empresas tinha horário preenchido: segurar
  // aqui seria uma automação que nunca dispara.
  it("empresa sem expediente configurado roda agora", async () => {
    mock(Company.findByPk).mockResolvedValue({ id: EMPRESA, schedules: [] });

    const adiou = await adiarParaExpediente({
      auto: automacao(),
      ticketId: 42,
      companyId: EMPRESA,
      event: "on_enter"
    });

    expect(adiou).toBe(false);
  });

  it("falha ao ler o horário vira rode-agora, nunca lança", async () => {
    mock(Company.findByPk).mockRejectedValue(new Error("banco fora"));

    await expect(
      adiarParaExpediente({
        auto: automacao(),
        ticketId: 42,
        companyId: EMPRESA,
        event: "on_enter"
      })
    ).resolves.toBe(false);
  });
});

describe("ExecutarAutomacaoAdiadaService", () => {
  const job = {
    automationId: 7,
    ticketId: 42,
    companyId: EMPRESA,
    event: "on_enter",
    actionUserId: null,
    adiadaEm: SEXTA_21H
  };

  it("na abertura, roda as ações pelo executor de sempre", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);

    await ExecutarAutomacaoAdiadaService(job);

    expect(ExecuteAutomationActionsService).toHaveBeenCalledTimes(1);
    const [acoes, ticketId, empresa, origem] = mock(
      ExecuteAutomationActionsService
    ).mock.calls[0];
    expect(acoes).toEqual([{ type: "template", templateName: "x" }]);
    expect(ticketId).toBe(42);
    expect(empresa).toBe(EMPRESA);
    expect(origem).toMatchObject({ automationId: 7, tagId: 250, event: "on_enter" });
  });

  it("o retroativo adiado roda as ações de ENTRADA e fica registrado como retroativo", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);

    await ExecutarAutomacaoAdiadaService({ ...job, event: "retroactive" });

    const [acoes, , , origem] = mock(ExecuteAutomationActionsService).mock.calls[0];
    expect(acoes).toEqual([{ type: "template", templateName: "x" }]);
    expect(origem.event).toBe("retroactive");
  });

  it("o idle adiado roda a lista inteira de ações", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);
    mock(KanbanAutomation.findOne).mockResolvedValue(
      automacao({ triggers: JSON.stringify([{ type: "idle_column", days: 2 }]) })
    );

    await ExecutarAutomacaoAdiadaService({ ...job, event: "idle" });

    expect(ExecuteAutomationActionsService).toHaveBeenCalledTimes(1);
  });

  it("automação apagada ou desligada não roda", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);
    mock(KanbanAutomation.findOne).mockResolvedValue(automacao({ active: false }));

    await ExecutarAutomacaoAdiadaService(job);

    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  // Entre adiar e rodar passam horas; mandar o template da coluna "Orçamento"
  // para quem já está em "Fechado" seria falar de um passo que já passou.
  it("card que saiu da coluna não recebe a automação", async () => {
    jest.spyOn(Date, "now").mockReturnValue(SEXTA_14H);
    mock(TicketTag.findOne).mockResolvedValue(null);

    await ExecutarAutomacaoAdiadaService(job);

    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
  });

  it("se a loja ainda está fechada na hora de rodar, espera de novo", async () => {
    // Continua sexta 21h: reagenda em vez de disparar fora do expediente.
    await ExecutarAutomacaoAdiadaService(job);

    expect(ExecuteAutomationActionsService).not.toHaveBeenCalled();
    expect(automacaoAdiadaQueue.add).toHaveBeenCalledTimes(1);
  });

  it("um job que estoura não lança", async () => {
    mock(KanbanAutomation.findOne).mockRejectedValue(new Error("banco fora"));

    await expect(ExecutarAutomacaoAdiadaService(job)).resolves.toBeUndefined();
  });
});

describe("cardAindaNaColuna", () => {
  it("coluna: o vínculo em TicketTags decide", async () => {
    expect(await cardAindaNaColuna(automacao(), 42, EMPRESA)).toBe(true);
    mock(TicketTag.findOne).mockResolvedValue(null);
    expect(await cardAindaNaColuna(automacao(), 42, EMPRESA)).toBe(false);
  });
});
