/*
 * As três leituras novas da API externa (2026-10-07), trazidas do que o CRM
 * antigo (DKW) tinha de bom: lead enriquecido (etapa + quando entrou + valor
 * + ganho/perda), colunas do funil e mensagens com `ack`.
 *
 * O que se protege: os quatro campos ORIGINAIS do lead não mudam de forma
 * (quem já lê a rota não pode quebrar); o `ack` sai como número; o `limit`
 * tem teto; o funil pedido fora da empresa é recusado.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketCloseReason", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketEvent", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
const camposDoCard = jest.fn(async (..._a: any[]) => [] as any[]);
jest.mock("../../../models/TicketCustomField", () => ({
  __esModule: true,
  default: { findAll: (...a: any[]) => camposDoCard(...a) }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelineDoTicket: jest.fn(async (_c: number, id: number | null) => id || 7),
  pipelineDaConexao: jest.fn(async () => 7),
  NOME_PADRAO_DA_RAIA: "Em aberto"
}));
jest.mock("../../TagServices/KanbanListService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import GetKanbanLeadService from "../GetKanbanLeadService";
import ListarColunasViaApiService from "../ListarColunasViaApiService";
import ListarMensagensViaApiService from "../ListarMensagensViaApiService";
import Whatsapp from "../../../models/Whatsapp";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import Pipeline from "../../../models/Pipeline";
import TicketCloseReason from "../../../models/TicketCloseReason";
import TicketEvent from "../../../models/TicketEvent";
import Message from "../../../models/Message";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import KanbanListService from "../../TagServices/KanbanListService";

const conexao = Whatsapp.findByPk as unknown as jest.Mock;
const acharTicket = Ticket.findOne as unknown as jest.Mock;
const acharTag = Tag.findOne as unknown as jest.Mock;
const etiquetasComuns = Tag.findAll as unknown as jest.Mock;
const vinculos = TicketTag.findAll as unknown as jest.Mock;
const acharFunil = Pipeline.findOne as unknown as jest.Mock;
const listarFunis = Pipeline.findAll as unknown as jest.Mock;
const acharMotivo = TicketCloseReason.findOne as unknown as jest.Mock;
const acharEvento = TicketEvent.findOne as unknown as jest.Mock;
const mensagens = Message.findAndCountAll as unknown as jest.Mock;
const acharContato = FindContactByNumber as unknown as jest.Mock;
const colunasDoFunil = KanbanListService as unknown as jest.Mock;

const EMPRESA = 21;
const CONTATO = { id: 10, number: "5511999990000", name: "Rafael" };
const ENTROU = new Date("2026-10-06T12:00:00Z");

beforeEach(() => {
  conexao.mockResolvedValue({ id: 3, companyId: EMPRESA });
  acharContato.mockResolvedValue(CONTATO);
  etiquetasComuns.mockResolvedValue([]);
});

describe("GetKanbanLeadService (lead enriquecido)", () => {
  it("devolve os campos personalizados com valor (o agente lê antes de ligar, 24/11)", async () => {
    acharTicket.mockResolvedValueOnce({ id: 503, status: "open", pipelineId: 7 });
    vinculos.mockResolvedValue([]);
    camposDoCard.mockResolvedValueOnce([
      { name: "Resumo da conversa", value: "Quer trocar a tela do iPhone 13; achou caro." },
      { name: "Modelo", value: "  " },
      { name: "Data de agendamento", value: "25/11 14:30" }
    ]);

    const lead = await GetKanbanLeadService({ whatsappId: 3, number: "11999990000" });

    expect(lead.fields).toEqual({
      "Resumo da conversa": "Quer trocar a tela do iPhone 13; achou caro.",
      "Data de agendamento": "25/11 14:30"
    });
  });

  it("mantém id/column/number/name e acrescenta etapa, valor e resultado", async () => {
    acharTicket.mockResolvedValueOnce({
      id: 500,
      status: "closed",
      pipelineId: 7,
      value: "1500.00",
      closeReasonId: 2,
      closeReason: "Venda",
      updatedAt: new Date("2026-10-07T00:00:00Z")
    });
    vinculos.mockResolvedValue([{ tagId: 40, createdAt: ENTROU }]);
    acharTag.mockResolvedValue({ id: 40, name: "Fechado" });
    acharFunil.mockResolvedValue({ id: 7, name: "Principal" });
    acharMotivo.mockResolvedValue({ name: "Venda", outcome: "ganho" });
    acharEvento.mockResolvedValue({ createdAt: new Date("2026-10-06T15:00:00Z") });

    const lead = await GetKanbanLeadService({ whatsappId: 3, number: "11999990000" });

    expect(lead).toMatchObject({
      id: 500,
      column: "Fechado",
      number: CONTATO.number,
      name: "Rafael",
      columnId: 40,
      enteredColumnAt: ENTROU,
      pipeline: { id: 7, name: "Principal" },
      status: "closed",
      value: 1500,
      closeReason: { name: "Venda", outcome: "ganho" }
    });
    expect(lead.closedAt).toEqual(new Date("2026-10-06T15:00:00Z"));
  });

  it("devolve as etiquetas comuns na ordem em que entraram (contexto do agente, 18/11)", async () => {
    acharTicket.mockResolvedValueOnce({ id: 502, status: "open", pipelineId: 7 });
    vinculos.mockResolvedValue([
      { tagId: 41, createdAt: new Date("2026-11-02T00:00:00Z") },
      { tagId: 40, createdAt: ENTROU },
      { tagId: 42, createdAt: new Date("2026-11-01T00:00:00Z") }
    ]);
    acharTag.mockResolvedValue({ id: 40, name: "Qualificação" });
    etiquetasComuns.mockResolvedValue([
      { id: 41, name: "FLUXO | Ag. Envio" },
      { id: 42, name: "ASSUNTO | Reparo" }
    ]);
    acharFunil.mockResolvedValue({ id: 7, name: "Principal" });

    const lead = await GetKanbanLeadService({ whatsappId: 3, number: "11999990000" });

    // a coluna (kanban 1) não entra em `tags`
    expect(lead.tags).toEqual(["ASSUNTO | Reparo", "FLUXO | Ag. Envio"]);
    expect(lead.column).toBe("Qualificação");
  });

  it("card na raia padrão e aberto: column null, sem fechamento", async () => {
    acharTicket.mockResolvedValueOnce({
      id: 501,
      contact: CONTATO,
      status: "open",
      pipelineId: null,
      value: null,
      closeReasonId: null,
      closeReason: null
    });
    vinculos.mockResolvedValue([]);
    acharFunil.mockResolvedValue({ id: 7, name: "Principal" });

    const lead = await GetKanbanLeadService({ whatsappId: 3, ticketId: 501 });

    expect(lead.column).toBeNull();
    expect(lead.columnId).toBeNull();
    expect(lead.enteredColumnAt).toBeNull();
    expect(lead.value).toBeNull();
    expect(lead.closeReason).toBeNull();
    expect(lead.closedAt).toBeNull();
    expect(acharEvento).not.toHaveBeenCalled();
  });

  it("contato inexistente → 404", async () => {
    acharContato.mockResolvedValueOnce(null);
    await expect(
      GetKanbanLeadService({ whatsappId: 3, number: "11900000000" })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("ListarColunasViaApiService", () => {
  const FUNIS = [
    { id: 7, name: "Principal", defaultLaneName: null },
    { id: 8, name: "Roleta", defaultLaneName: "Fila" }
  ];

  it("sem pipelineId usa o funil da conexão e devolve as colunas na ordem do quadro", async () => {
    listarFunis.mockResolvedValue(FUNIS);
    colunasDoFunil.mockResolvedValue([
      { id: 40, name: "Agendado", color: "#0f0", position: 1, manterAgentePausado: false },
      { id: 41, name: "Suporte", color: null, position: 2, manterAgentePausado: true }
    ]);

    const r = await ListarColunasViaApiService({ whatsappId: 3 });

    expect(r.pipeline).toEqual({ id: 7, name: "Principal" });
    expect(r.defaultLane).toBe("Em aberto");
    expect(r.columns.map(c => c.name)).toEqual(["Agendado", "Suporte"]);
    expect(r.columns[1].holdsAgent).toBe(true);
    expect(r.pipelines).toHaveLength(2);
    expect(colunasDoFunil).toHaveBeenCalledWith({ companyId: EMPRESA, pipelineId: 7 });
  });

  it("pipelineId de outro funil da empresa troca o quadro e a raia", async () => {
    listarFunis.mockResolvedValue(FUNIS);
    colunasDoFunil.mockResolvedValue([]);
    const r = await ListarColunasViaApiService({ whatsappId: 3, pipelineId: 8 });
    expect(r.pipeline).toEqual({ id: 8, name: "Roleta" });
    expect(r.defaultLane).toBe("Fila");
  });

  it("pipelineId que não é da empresa → 404", async () => {
    listarFunis.mockResolvedValue(FUNIS);
    await expect(
      ListarColunasViaApiService({ whatsappId: 3, pipelineId: 99 })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("ListarMensagensViaApiService", () => {
  beforeEach(() => {
    acharTicket.mockResolvedValue({ id: 500, status: "open", contact: CONTATO });
  });

  it("devolve as últimas N em ordem cronológica, com ack numérico", async () => {
    mensagens.mockResolvedValue({
      count: 3,
      rows: [
        { id: "c", fromMe: true, body: "oi", mediaType: "chat", ack: 2, read: false, failureReason: null, createdAt: new Date(3) },
        { id: "b", fromMe: false, body: "", mediaType: "audio", ack: "0", read: true, failureReason: null, createdAt: new Date(2) }
      ]
    });

    const r = await ListarMensagensViaApiService({ whatsappId: 3, number: "11999990000", limit: 2 });

    expect(r.ticketId).toBe(500);
    expect(r.total).toBe(3);
    expect(r.messages.map(m => m.id)).toEqual(["b", "c"]);
    expect(r.messages[0].ack).toBe(0);
    expect(r.messages[1].ack).toBe(2);
    expect(mensagens.mock.calls[0][0].limit).toBe(2);
  });

  it("limit ausente = 50, acima do teto = 200, inválido = 50", async () => {
    mensagens.mockResolvedValue({ count: 0, rows: [] });
    await ListarMensagensViaApiService({ whatsappId: 3, ticketId: 500 });
    await ListarMensagensViaApiService({ whatsappId: 3, ticketId: 500, limit: 999 });
    await ListarMensagensViaApiService({ whatsappId: 3, ticketId: 500, limit: -1 });
    expect(mensagens.mock.calls.map(c => c[0].limit)).toEqual([50, 200, 50]);
  });

  it("não expõe o dataJson do provedor", async () => {
    mensagens.mockResolvedValue({ count: 0, rows: [] });
    await ListarMensagensViaApiService({ whatsappId: 3, ticketId: 500 });
    expect(mensagens.mock.calls[0][0].attributes).not.toContain("dataJson");
  });
});
