/*
 * O funil "com números" da API externa (bloco 1 do Rafael, 07/10/2026). O que se protege: só cards ABERTOS contam
 * por coluna; a raia soma os abertos sem coluna; entradas/saídas vêm da fotografia do evento; automação legada e nova
 * viram a mesma forma; execuções contam por status; fechamentos classificam por resultado do motivo e "sem motivo".
 */
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Pipeline", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketEvent", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketCloseReason", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/KanbanAutomation", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/KanbanAutomationRun", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../TagServices/KanbanListService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelineDaConexao: jest.fn(async () => 7),
  NOME_PADRAO_DA_RAIA: "Em aberto"
}));

import ListarFunilViaApiService from "../ListarFunilViaApiService";
import Whatsapp from "../../../models/Whatsapp";
import Pipeline from "../../../models/Pipeline";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import TicketEvent from "../../../models/TicketEvent";
import TicketCloseReason from "../../../models/TicketCloseReason";
import KanbanAutomation from "../../../models/KanbanAutomation";
import KanbanAutomationRun from "../../../models/KanbanAutomationRun";
import KanbanListService from "../../TagServices/KanbanListService";

const m = (x: unknown) => x as unknown as jest.Mock;
const DIA = 864e5;

beforeEach(() => {
  m(Whatsapp.findByPk).mockResolvedValue({ id: 3, companyId: 21 });
  m(Pipeline.findOne).mockResolvedValue({ id: 7, name: "Principal", defaultLaneName: null });
  m(KanbanListService).mockResolvedValue([
    { id: 40, name: "Agendado", position: 1, manterAgentePausado: false },
    { id: 41, name: "Suporte", position: 2, manterAgentePausado: true }
  ]);
  // abertos: 100,101,102 ; 103 está fechado (não vem)
  m(Ticket.findAll).mockImplementation(async (q: any) => {
    if (q?.attributes?.includes("closeReasonId")) return [{ id: 200, closeReasonId: 1 }, { id: 201, closeReasonId: 2 }, { id: 202, closeReasonId: null }];
    return [{ id: 100 }, { id: 101 }, { id: 102 }];
  });
  m(TicketTag.findAll).mockResolvedValue([
    { ticketId: 100, tagId: 40, createdAt: new Date(Date.now() - 2 * DIA) },
    { ticketId: 101, tagId: 40, createdAt: new Date(Date.now() - 4 * DIA) },
    { ticketId: 103, tagId: 41, createdAt: new Date(Date.now() - 40 * DIA) } // fechado: não conta
  ]);
  m(TicketEvent.findAll).mockImplementation(async (q: any) => {
    if (q?.where?.type === "column_changed") return [{ payload: { fromTagId: null, toTagId: 40 } }, { payload: { fromTagId: 40, toTagId: 41 } }];
    return [{ ticketId: 200 }, { ticketId: 201 }, { ticketId: 202 }, { ticketId: 200 }];
  });
  m(TicketCloseReason.findAll).mockResolvedValue([{ id: 1, outcome: "ganho" }, { id: 2, outcome: "perda" }]);
  m(KanbanAutomation.findAll).mockResolvedValue([
    { id: 9, name: "Lembrete", active: true, tagId: 40, triggers: JSON.stringify([{ type: "on_enter" }]), actions: JSON.stringify([{ type: "template", templateName: "lembrete_24h" }, { type: "move_column", targetTagId: 41 }]), settings: JSON.stringify({ respectBusinessHours: true }) },
    { id: 10, name: "Legada", active: false, tagId: 41, triggers: null, actions: null, trigger: "on_enter", action: "message", config: "{}", settings: null }
  ]);
  m(KanbanAutomationRun.findAll).mockResolvedValue([
    { automationId: 9, status: "sucesso", createdAt: new Date(Date.now() - DIA) },
    { automationId: 9, status: "falha", createdAt: new Date(Date.now() - 2 * DIA) }
  ]);
});

it("monta colunas, raia, automações, execuções e fechamentos", async () => {
  const f = await ListarFunilViaApiService({ whatsappId: 3, dias: 30 });

  expect(f.pipeline).toEqual({ id: 7, name: "Principal", closedTagId: null });
  expect(f.columns.map(c => c.name)).toEqual(["Em aberto", "Agendado", "Suporte"]);
  const [raia, agendado, suporte] = f.columns;
  expect(raia.cards).toBe(1); // 102 aberto sem coluna
  // 28/10: a mesma régua do quadro — importado do celular e grupo ficam de fora (Jacell: API 1.123 × tela 14)
  const consultaDosAbertos = m(Ticket.findAll).mock.calls.find((c: any) => !c[0]?.attributes?.includes("closeReasonId"))?.[0];
  expect(consultaDosAbertos.where).toMatchObject({ importedHistory: false, isGroup: false });
  expect(agendado.cards).toBe(2);
  expect(agendado.paradoMedioDias).toBe(3);
  expect(agendado.maisAntigoDias).toBe(4);
  expect(agendado.entradas).toBe(1);
  expect(agendado.saidas).toBe(1);
  expect(suporte.cards).toBe(0); // 103 está fechado
  expect(suporte.entradas).toBe(1);
  expect(suporte.holdsAgent).toBe(true);

  expect(f.automations).toHaveLength(2);
  expect(f.automations[0]).toMatchObject({
    id: 9, active: true, column: { id: 40, name: "Agendado" }, triggers: ["on_enter"],
    actions: ["template:lembrete_24h", "move_column:Suporte"], runs: { total: 2, sucesso: 1, parcial: 0, falha: 1 }
  });
  expect(f.automations[0].lastRunAt).toBeInstanceOf(Date);
  expect(f.automations[1]).toMatchObject({ id: 10, active: false, triggers: ["on_enter"], actions: ["message"], runs: { total: 0, sucesso: 0, parcial: 0, falha: 0 }, lastRunAt: null });

  expect(f.fechados).toEqual({ total: 3, ganho: 1, perda: 1, neutro: 0, semMotivo: 1 });
});

// 19/11/2026 (IBTECH, "322 serviços fechados"): entradas conta MOVIMENTO; o relatório semanal precisa de CARDS.
it("cards distintos: o card que sai e volta, ou passa por duas colunas de fechamento, é um só", async () => {
  m(KanbanListService).mockResolvedValue([
    { id: 40, name: "Serviço finalizado", position: 1 },
    { id: 41, name: "Fechado", position: 2, papel: "closed" },
    { id: 42, name: "Pós-venda", position: 3, papel: "support" }
  ]);
  m(TicketEvent.findAll).mockImplementation(async (q: any) => {
    if (q?.where?.type !== "column_changed") return [];
    return [
      { ticketId: 500, payload: { fromTagId: null, toTagId: 40 } },
      { ticketId: 500, payload: { fromTagId: 40, toTagId: 42 } },
      { ticketId: 500, payload: { fromTagId: 42, toTagId: 40 } }, // voltou do pós-venda
      { ticketId: 500, payload: { fromTagId: 40, toTagId: 41 } }, // e foi para a outra coluna de fechamento
      { ticketId: 501, payload: { fromTagId: null, toTagId: 41 } }
    ];
  });
  const f = await ListarFunilViaApiService({ whatsappId: 3, dias: 7 });
  const [, finalizado, fechado, posVenda] = f.columns;
  expect(finalizado.entradas).toBe(2); // movimentos: continua como era
  expect(finalizado.entradasCards).toBe(1);
  expect(fechado.entradasCards).toBe(2);
  expect(posVenda.fechamento).toBe(false);
  expect(f.cardsEmFechamento).toBe(2); // 500 e 501, não 4
  const consulta = m(TicketEvent.findAll).mock.calls.find((c: any) => c[0]?.where?.type === "column_changed")?.[0];
  expect(consulta.attributes).toContain("ticketId");
});

it("janela tem piso 1 e teto 180 dias", async () => {
  expect((await ListarFunilViaApiService({ whatsappId: 3, dias: 0 })).dias).toBe(30);
  expect((await ListarFunilViaApiService({ whatsappId: 3, dias: 999 })).dias).toBe(180);
});

it("pipelineId de outra empresa → 404", async () => {
  m(Pipeline.findOne).mockResolvedValueOnce(null);
  await expect(ListarFunilViaApiService({ whatsappId: 3, pipelineId: 99 })).rejects.toMatchObject({ statusCode: 404 });
});
