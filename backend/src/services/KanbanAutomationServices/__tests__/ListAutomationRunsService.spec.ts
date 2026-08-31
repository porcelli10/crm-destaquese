/*
 * A consulta que alimenta a gaveta "Execuções de Automação".
 *
 * Dois testes aqui não são zelo:
 *
 * 1. **O `to` cai no FIM do dia.** Uma data sem hora é meia-noite, e o filtro
 *    "até hoje" descartaria tudo o que rodou hoje — o defeito clássico deste
 *    tipo de tela, e o mais fácil de não perceber porque a tela fica só um
 *    pouco vazia.
 * 2. **O `status` é lista fechada.** Valor de fora é ignorado, nunca repassado.
 */
jest.mock("../../../models/KanbanAutomationRun", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));

import { Op } from "sequelize";
import ListAutomationRunsService from "../ListAutomationRunsService";
import KanbanAutomationRun from "../../../models/KanbanAutomationRun";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

const linha = (over: any = {}) => ({
  id: 1,
  ticketId: 42,
  automationId: 9,
  tagId: 216,
  automationName: "Varejo",
  columnName: "Varejo",
  event: "on_enter",
  status: "sucesso",
  actions: JSON.stringify([{ type: "notify", ok: true }]),
  createdAt: new Date("2026-08-31T12:00:00Z"),
  ticket: { id: 42, uuid: "uuid-42", contact: { name: "João", number: "5511999" } },
  ...over
});

const consulta = () => mock(KanbanAutomationRun.findAndCountAll).mock.calls[0][0];

beforeEach(() => {
  mock(KanbanAutomationRun.findAndCountAll).mockResolvedValue({
    count: 1,
    rows: [linha()]
  });
});

describe("ListAutomationRunsService", () => {
  it("devolve a execução com o contato e as ações já parseadas", async () => {
    const r = await ListAutomationRunsService({ companyId: EMPRESA });

    expect(r.count).toBe(1);
    expect(r.hasMore).toBe(false);
    expect(r.runs[0]).toMatchObject({
      ticketId: 42,
      uuid: "uuid-42",
      contactName: "João",
      contactNumber: "5511999",
      automationName: "Varejo",
      status: "sucesso"
    });
    expect(r.runs[0].acoes).toEqual([{ type: "notify", ok: true }]);
  });

  it("a empresa entra sempre no where", async () => {
    await ListAutomationRunsService({ companyId: EMPRESA });
    expect(consulta().where.companyId).toBe(EMPRESA);
  });

  it("filtra por coluna e por automação", async () => {
    await ListAutomationRunsService({
      companyId: EMPRESA,
      tagId: "216",
      automationId: "9"
    });
    expect(consulta().where).toMatchObject({ tagId: 216, automationId: 9 });
  });

  it("ignora id que não é inteiro positivo", async () => {
    await ListAutomationRunsService({
      companyId: EMPRESA,
      tagId: "abc",
      automationId: "-3"
    });
    expect(consulta().where.tagId).toBeUndefined();
    expect(consulta().where.automationId).toBeUndefined();
  });

  it("o status é lista fechada", async () => {
    await ListAutomationRunsService({ companyId: EMPRESA, status: "falha" });
    expect(consulta().where.status).toBe("falha");

    mock(KanbanAutomationRun.findAndCountAll).mockClear();
    await ListAutomationRunsService({ companyId: EMPRESA, status: "qualquer" });
    expect(consulta().where.status).toBeUndefined();
  });

  /*
   * Sem isto, "até hoje" descarta tudo o que rodou hoje: a data sem hora é
   * meia-noite.
   */
  it("o `to` cobre o dia inteiro", async () => {
    await ListAutomationRunsService({
      companyId: EMPRESA,
      from: "2026-08-30",
      to: "2026-08-31"
    });

    const faixa = consulta().where.createdAt;
    expect(faixa[Op.gte]).toEqual(new Date("2026-08-30T00:00:00"));
    expect(faixa[Op.lte]).toEqual(new Date("2026-08-31T23:59:59.999"));
  });

  /*
   * Sem busca o include NÃO pode ser obrigatório: uma execução cujo ticket
   * perdeu o contato sumiria da lista sem explicação.
   */
  it("o include só vira obrigatório quando há busca", async () => {
    await ListAutomationRunsService({ companyId: EMPRESA });
    expect(consulta().include[0].required).toBe(false);

    mock(KanbanAutomationRun.findAndCountAll).mockClear();
    await ListAutomationRunsService({ companyId: EMPRESA, searchParam: "João" });
    const inc = consulta().include[0];
    expect(inc.required).toBe(true);
    expect(inc.include[0].where[Op.or]).toHaveLength(2);
  });

  it("JSON de ações corrompido vira lista vazia, não derruba a listagem", async () => {
    mock(KanbanAutomationRun.findAndCountAll).mockResolvedValue({
      count: 1,
      rows: [linha({ actions: "{isto nao e json" })]
    });

    const r = await ListAutomationRunsService({ companyId: EMPRESA });
    expect(r.runs[0].acoes).toEqual([]);
    expect(r.runs[0].status).toBe("sucesso");
  });

  it("pagina de 20 em 20 e diz quando há mais", async () => {
    mock(KanbanAutomationRun.findAndCountAll).mockResolvedValue({
      count: 45,
      rows: new Array(20).fill(null).map((_, i) => linha({ id: i + 1 }))
    });

    const r = await ListAutomationRunsService({
      companyId: EMPRESA,
      pageNumber: 2
    });

    expect(consulta().limit).toBe(20);
    expect(consulta().offset).toBe(20);
    expect(r.hasMore).toBe(true);
  });

  it("ordena do mais recente para o mais antigo", async () => {
    await ListAutomationRunsService({ companyId: EMPRESA });
    expect(consulta().order).toEqual([["createdAt", "DESC"]]);
  });
});
