// Models mockados por factory (não carrega o Sequelize real / sem banco).
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn(), sum: jest.fn() }
}));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/ServiceOrderSituation", () => ({ __esModule: true, default: {} }));
const mockSituacoes = jest.fn().mockResolvedValue([]);
jest.mock("../situacoesDaOs", () => ({ listarSituacoes: (...a: any[]) => mockSituacoes(...a) }));

import { Op } from "sequelize";

import ListServiceOrderBoardService from "../ListServiceOrderBoardService";
import ServiceOrder from "../../../models/ServiceOrder";
import { SERVICE_ORDER_STATUSES } from "../serviceOrderStatus";
import { buildServiceOrderWhere } from "../serviceOrderFilters";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 42;

beforeEach(() => {
  jest.clearAllMocks();
  mock(ServiceOrder.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
  mock(ServiceOrder.sum).mockResolvedValue(null);
});

describe("colunas do quadro", () => {
  it("devolve uma coluna por status do fluxo, na ordem do fluxo", async () => {
    const { columns } = await ListServiceOrderBoardService({
      companyId: COMPANY
    });

    expect(columns.map(c => c.status)).toEqual([...SERVICE_ORDER_STATUSES]);
  });

  it("mantém coluna vazia — ela é um passo do fluxo, não um acaso", async () => {
    // Sumir com "Reprovado" só porque nada foi reprovado ainda esconderia para
    // onde arrastar.
    const { columns } = await ListServiceOrderBoardService({
      companyId: COMPANY
    });

    expect(columns).toHaveLength(SERVICE_ORDER_STATUSES.length);
    columns.forEach(coluna => {
      expect(coluna.orders).toEqual([]);
      expect(coluna.total).toBe(0);
    });
  });

  it("traz o rótulo em português junto do status", async () => {
    const { columns } = await ListServiceOrderBoardService({
      companyId: COMPANY
    });

    const aberto = columns.find(c => c.status === "aberto");
    const avaliacao = columns.find(c => c.status === "avaliacao");
    expect(aberto?.label).toBe("Aberto");
    expect(avaliacao?.label).toBe("Em avaliação");
  });
});

describe("limite por coluna", () => {
  it("pede no máximo 50 por coluna", async () => {
    await ListServiceOrderBoardService({ companyId: COMPANY });

    mock(ServiceOrder.findAndCountAll).mock.calls.forEach(([opcoes]) => {
      expect(opcoes.limit).toBe(50);
    });
  });

  it("o total é a contagem REAL, não o que coube na coluna", async () => {
    // A tela mostra "50 de 312"; devolver 50 como total esconderia a fila.
    mock(ServiceOrder.findAndCountAll).mockResolvedValue({
      count: 312,
      rows: new Array(50).fill({ id: 1 })
    });

    const { columns, limitePorColuna } = await ListServiceOrderBoardService({
      companyId: COMPANY
    });

    expect(limitePorColuna).toBe(50);
    expect(columns[0].total).toBe(312);
    expect(columns[0].orders).toHaveLength(50);
  });

  it("o valor do cabeçalho soma a coluna INTEIRA, com o mesmo where", async () => {
    mock(ServiceOrder.sum).mockResolvedValue("1250.5");

    const { columns } = await ListServiceOrderBoardService({ companyId: COMPANY });

    expect(columns[0].valorTotal).toBe(1250.5);
    const [campo, { where }] = mock(ServiceOrder.sum).mock.calls[0];
    expect(campo).toBe("totalValue");
    expect(where).toEqual(mock(ServiceOrder.findAndCountAll).mock.calls[0][0].where);
  });

  it("coluna vazia vale zero, não NaN", async () => {
    const { columns } = await ListServiceOrderBoardService({ companyId: COMPANY });
    expect(columns[0].valorTotal).toBe(0);
  });

  it("ordena por updatedAt desc — o cartão recém-movido fica no topo", async () => {
    await ListServiceOrderBoardService({ companyId: COMPANY });

    mock(ServiceOrder.findAndCountAll).mock.calls.forEach(([opcoes]) => {
      expect(opcoes.order).toEqual([["updatedAt", "DESC"]]);
    });
  });

  it("não restringe `attributes` — as FKs precisam sobreviver à subconsulta", async () => {
    /*
     * Com `limit` + include de hasMany, o Sequelize pagina numa subconsulta e
     * junta por fora: o que não estiver no `attributes` some da subconsulta e o
     * JOIN estoura com "column does not exist". É a armadilha já documentada
     * nos Relatórios; aqui o seguro é não ter `attributes` nenhum.
     */
    await ListServiceOrderBoardService({ companyId: COMPANY });

    mock(ServiceOrder.findAndCountAll).mock.calls.forEach(([opcoes]) => {
      expect(opcoes.attributes).toBeUndefined();
    });
  });
});

describe("filtros", () => {
  it("cada coluna busca só o próprio status, na empresa certa", async () => {
    await ListServiceOrderBoardService({ companyId: COMPANY });

    const chamadas = mock(ServiceOrder.findAndCountAll).mock.calls;
    expect(chamadas).toHaveLength(SERVICE_ORDER_STATUSES.length);

    chamadas.forEach(([opcoes], i) => {
      expect(opcoes.where.companyId).toBe(COMPANY);
      expect(opcoes.where.status).toBe(SERVICE_ORDER_STATUSES[i]);
    });
  });

  it("a busca vale, e é a MESMA do construtor da listagem", async () => {
    await ListServiceOrderBoardService({
      companyId: COMPANY,
      searchParam: "iPhone"
    });

    const doQuadro = mock(ServiceOrder.findAndCountAll).mock.calls[0][0].where;
    const daListagem: any = buildServiceOrderWhere({
      companyId: COMPANY,
      searchParam: "iPhone"
    });

    // Duas construções do mesmo filtro divergem com o tempo, e a divergência
    // apareceria como "a lista achou 8, o quadro achou 6".
    expect(doQuadro[Op.or]).toEqual(daListagem[Op.or]);
  });

  it("um status pedido por fora é IGNORADO — o quadro mostra todas as colunas", async () => {
    // Filtrar por um status deixaria as outras seis colunas vazias sem
    // explicação; por isso o board não repassa `status` ao construtor.
    await ListServiceOrderBoardService({
      companyId: COMPANY,
      // @ts-expect-error — de propósito: o serviço não aceita `status`
      status: "concluido"
    });

    const chamadas = mock(ServiceOrder.findAndCountAll).mock.calls;
    expect(chamadas.map(c => c[0].where.status)).toEqual([
      ...SERVICE_ORDER_STATUSES
    ]);
  });

  it("o período entra no filtro", async () => {
    await ListServiceOrderBoardService({
      companyId: COMPANY,
      dateFrom: "2026-08-01",
      dateTo: "2026-08-13"
    });

    const where = mock(ServiceOrder.findAndCountAll).mock.calls[0][0].where;
    expect(where.createdAt[Op.gte]).toEqual(new Date("2026-08-01T00:00:00"));
    expect(where.createdAt[Op.lte]).toEqual(new Date("2026-08-13T23:59:59"));
  });
});

describe("o quadro não grava nada", () => {
  it("é só leitura: nenhum update/create no model", async () => {
    await ListServiceOrderBoardService({ companyId: COMPANY });

    // Mover cartão passa pelo UpdateServiceOrderService (que carimba histórico
    // e avisa o cliente). Se algum dia aparecer escrita aqui, são duas
    // implementações da troca de status — e o teste avisa.
    expect((ServiceOrder as any).update).toBeUndefined();
    expect((ServiceOrder as any).create).toBeUndefined();
  });
});

describe("situações da empresa no quadro (2026-12-03)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(ServiceOrder.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
    mock(ServiceOrder.sum).mockResolvedValue(0);
  });

  it("entra logo depois da etapa a que equivale, e cada coluna busca só as dela", async () => {
    mockSituacoes.mockResolvedValueOnce([{ id: 7, name: "Aguardando peça", color: "#ff0000", baseStatus: "aprovado" }]);
    const { columns } = await ListServiceOrderBoardService({ companyId: COMPANY });
    const chaves = columns.map(c => c.key);
    expect(chaves.indexOf("s:7")).toBe(chaves.indexOf("aprovado") + 1);
    const sit = columns.find(c => c.key === "s:7")!;
    expect(sit).toMatchObject({ status: "aprovado", situationId: 7, label: "Aguardando peça", color: "#ff0000" });

    const wheres = mock(ServiceOrder.findAndCountAll).mock.calls.map(c => c[0].where);
    expect(wheres).toContainEqual(expect.objectContaining({ status: "aprovado", situationId: null }));
    expect(wheres).toContainEqual(expect.objectContaining({ status: "aprovado", situationId: 7 }));
  });
});
