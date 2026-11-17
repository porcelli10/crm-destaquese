/*
 * A O.S. aberta pela automação do Kanban.
 *
 * O teste que importa é o de "já tem O.S. em andamento": arrastar o card para
 * fora e de volta abriria uma segunda O.S. para o mesmo conserto, e ela
 * apareceria no balcão como serviço que ninguém pediu.
 */
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/ContactAgentField", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../../models/TicketCustomField", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../helpers", () => ({
  __esModule: true,
  emitServiceOrder: jest.fn(),
  reloadServiceOrder: jest.fn(async (id: number) => ({ id }))
}));
jest.mock("../CreateServiceOrderService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 77, number: 12 }))
}));

import { Op } from "sequelize";
import CriarOsPelaAutomacaoService, {
  STATUS_QUE_ENCERRAM
} from "../CriarOsPelaAutomacaoService";
import ServiceOrder from "../../../models/ServiceOrder";
import ContactAgentField from "../../../models/ContactAgentField";
import TicketCustomField from "../../../models/TicketCustomField";
import CreateServiceOrderService from "../CreateServiceOrderService";

const mock = (fn: any) => fn as jest.Mock;

const base = {
  ticketId: 42,
  contactId: 9,
  companyId: 21,
  automacao: "Agendado"
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(ServiceOrder.findOne).mockResolvedValue(null);
  mock(ContactAgentField.findAll).mockResolvedValue([]);
  mock(TicketCustomField.findAll).mockResolvedValue([]);
  mock(CreateServiceOrderService).mockResolvedValue({ id: 77, number: 12 });
});

describe("CriarOsPelaAutomacaoService", () => {
  it("abre a O.S. amarrada ao atendimento e ao contato, em aberto", async () => {
    const r = await CriarOsPelaAutomacaoService(base);

    expect(r).toEqual({ criada: true, serviceOrderId: 77, numero: 12 });
    expect(CreateServiceOrderService).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 21,
        ticketId: 42,
        contactId: 9,
        status: "aberto",
        openedByName: "Automação «Agendado»"
      })
    );
  });

  it("NÃO cria uma segunda O.S. enquanto houver uma em andamento", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue({
      id: 5,
      number: 3,
      status: "orcamento"
    });

    const r = await CriarOsPelaAutomacaoService(base);

    expect(r.criada).toBe(false);
    expect(r.numero).toBe(3);
    expect(r.motivo).toContain("nº 3");
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("a busca da O.S. em andamento exclui só concluída e reprovada, e é escopada pela empresa", async () => {
    await CriarOsPelaAutomacaoService(base);

    const where = mock(ServiceOrder.findOne).mock.calls[0][0].where;
    expect(where.ticketId).toBe(42);
    expect(where.companyId).toBe(21);
    expect(where.status[Op.notIn]).toEqual(STATUS_QUE_ENCERRAM);
    expect(STATUS_QUE_ENCERRAM).toEqual(["concluido", "reprovado", "sem_reparo"]);
  });

  it("O.S. já encerrada não trava: o cliente voltou com outro conserto", async () => {
    // O findOne já filtra por status; aqui o mock devolve nulo porque a única
    // O.S. do ticket é `concluido`. O que se afirma é que nada mais barra.
    mock(ServiceOrder.findOne).mockResolvedValue(null);

    const r = await CriarOsPelaAutomacaoService(base);
    expect(r.criada).toBe(true);
  });

  it("preenche aparelho, endereço e interesse a partir da ficha do cliente", async () => {
    mock(ContactAgentField.findAll).mockResolvedValue([
      { name: "Aparelho/modelo", value: "iPhone 11" },
      { name: "endereço", value: " Rua A, 10 " },
      { name: "Interesse", value: "trocar a tela" }
    ]);

    await CriarOsPelaAutomacaoService(base);

    expect(CreateServiceOrderService).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "iPhone 11",
        address: "Rua A, 10",
        reportedIssue: "trocar a tela"
      })
    );
    expect(ContactAgentField.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contactId: 9, companyId: 21 } })
    );
  });

  it("tipo, marca, modelo e problema relatado saem da ficha, e o card cobre o que falta", async () => {
    mock(ContactAgentField.findAll).mockResolvedValue([
      { name: "Tipo de equipamento", value: "Notebook" },
      { name: "Marca", value: "Dell" },
      { name: "Modelo", value: "Inspiron 15" },
      { name: "Aparelho/modelo", value: "notebook dell" },
      { name: "Problema relatado", value: "não liga" },
      { name: "Interesse", value: "orçamento" }
    ]);
    mock(TicketCustomField.findAll).mockResolvedValue([
      { name: "Endereço", value: "Rua B, 2" }
    ]);

    await CriarOsPelaAutomacaoService(base);

    expect(CreateServiceOrderService).toHaveBeenCalledWith(
      expect.objectContaining({
        equipmentType: "Notebook",
        brand: "Dell",
        // "Modelo" vence "Aparelho/modelo"; "Problema relatado" vence "Interesse".
        model: "Inspiron 15",
        reportedIssue: "não liga",
        address: "Rua B, 2"
      })
    );
    expect(TicketCustomField.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ticketId: base.ticketId, companyId: 21 } })
    );
  });

  it("com completarExistente, preenche na O.S. em andamento só o que está em branco — a corrida com o agente", async () => {
    const existente = {
      id: 127, number: 1, status: "aberto",
      equipmentType: null, brand: "", model: "iPhone 11 (digitado)", reportedIssue: null,
      address: null, deliveryForecast: null,
      update: jest.fn()
    };
    mock(ServiceOrder.findOne).mockResolvedValue(existente);
    mock(TicketCustomField.findAll).mockResolvedValue([
      { name: "Tipo de equipamento", value: "celular" },
      { name: "Marca", value: "Apple" },
      { name: "Modelo", value: "iPhone 13" },
      { name: "Problema relatado", value: "tela escura após queda" }
    ]);
    const previsao = new Date(2026, 8, 21);

    const r = await CriarOsPelaAutomacaoService({ ...base, completarExistente: true, deliveryForecast: previsao });

    expect(r.criada).toBe(false);
    expect(r.completada).toEqual(["equipmentType", "brand", "reportedIssue", "deliveryForecast"]);
    expect(existente.update).toHaveBeenCalledWith({
      equipmentType: "celular",
      brand: "Apple",
      reportedIssue: "tela escura após queda",
      deliveryForecast: previsao
    });
    // O modelo que alguém digitou fica.
    expect(existente.update.mock.calls[0][0].model).toBeUndefined();
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("sem completarExistente, a O.S. em andamento continua intocada", async () => {
    const existente = { id: 127, number: 1, status: "aberto", equipmentType: null, update: jest.fn() };
    mock(ServiceOrder.findOne).mockResolvedValue(existente);
    mock(TicketCustomField.findAll).mockResolvedValue([{ name: "Marca", value: "Apple" }]);

    const r = await CriarOsPelaAutomacaoService(base);

    expect(r.criada).toBe(false);
    expect(existente.update).not.toHaveBeenCalled();
  });

  it("o texto da ação vence o Interesse da ficha", async () => {
    mock(ContactAgentField.findAll).mockResolvedValue([
      { name: "Interesse", value: "trocar a tela" }
    ]);

    await CriarOsPelaAutomacaoService({
      ...base,
      reportedIssue: "Agendado pelo Kanban"
    });

    expect(mock(CreateServiceOrderService).mock.calls[0][0].reportedIssue).toBe(
      "Agendado pelo Kanban"
    );
  });

  it("ficha sem os campos deixa a O.S. nascer só com cliente e telefone", async () => {
    mock(ContactAgentField.findAll).mockResolvedValue([
      { name: "Forma de pagamento", value: "pix" }
    ]);

    await CriarOsPelaAutomacaoService(base);

    const args = mock(CreateServiceOrderService).mock.calls[0][0];
    expect(args.model).toBeUndefined();
    expect(args.address).toBeUndefined();
    expect(args.reportedIssue).toBeUndefined();
  });

  it("status fora da lista cai em aberto, nunca vira erro", async () => {
    await CriarOsPelaAutomacaoService({ ...base, status: "qualquer" });
    expect(mock(CreateServiceOrderService).mock.calls[0][0].status).toBe("aberto");

    jest.clearAllMocks();
    mock(ServiceOrder.findOne).mockResolvedValue(null);
    mock(CreateServiceOrderService).mockResolvedValue({ id: 1, number: 1 });
    await CriarOsPelaAutomacaoService({ ...base, status: "avaliacao" });
    expect(mock(CreateServiceOrderService).mock.calls[0][0].status).toBe(
      "avaliacao"
    );
  });

  it("atendimento sem contato não cria, e diz por quê", async () => {
    const r = await CriarOsPelaAutomacaoService({ ...base, contactId: null });

    expect(r.criada).toBe(false);
    expect(r.motivo).toMatch(/contato/);
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("NUNCA lança: a falha vira motivo, e a fila de ações segue", async () => {
    mock(CreateServiceOrderService).mockRejectedValue(new Error("banco fora"));

    await expect(CriarOsPelaAutomacaoService(base)).resolves.toEqual({
      criada: false,
      motivo: "banco fora"
    });
  });
});
