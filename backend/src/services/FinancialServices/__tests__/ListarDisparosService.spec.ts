const findAndCountAll = jest.fn();
const count = jest.fn();

jest.mock("../../../models/ChargeDispatch", () => ({
  __esModule: true,
  default: {
    findAndCountAll: (...a: any[]) => findAndCountAll(...a),
    count: (...a: any[]) => count(...a)
  }
}));

jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/FinancialEntry", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));

import ListarDisparosService from "../ListarDisparosService";

const disparo = (over: any = {}) => ({
  id: 1,
  createdAt: new Date("2026-08-31T12:00:00Z"),
  origin: "regua",
  delivered: true,
  stepName: "D+7",
  stepOffsetDays: 7,
  daysOverdue: 7,
  message: "Oi Maria",
  results: { email: { ok: true }, sms: { ok: false, motivo: "sem_integracao" } },
  financialEntry: {
    id: 10,
    description: "Troca de tela",
    // O driver devolve DECIMAL como STRING.
    amount: "120.00",
    dueDate: "2026-08-24",
    contact: { id: 5, name: "Maria" }
  },
  user: null,
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  findAndCountAll.mockResolvedValue({ rows: [disparo()], count: 1 });
  count.mockResolvedValue(1);
});

describe("o escopo por empresa nunca sai do where", () => {
  /*
   * É a guarda que impede uma empresa de ler as cobranças de outra. Ela precisa
   * estar na CONSULTA, e não numa checagem depois — mesma régua do motivo de
   * finalização e da ficha do cliente.
   */
  it("filtra por companyId na listagem e nos dois contadores", async () => {
    await ListarDisparosService({ companyId: 9 });

    expect(findAndCountAll.mock.calls[0][0].where.companyId).toBe(9);

    count.mock.calls.forEach(([opcoes]) => {
      expect(opcoes.where.companyId).toBe(9);
    });
  });
});

describe("os filtros são uma lista FECHADA", () => {
  it("aceita as origens conhecidas", async () => {
    await ListarDisparosService({ companyId: 1, origem: "regua" });
    expect(findAndCountAll.mock.calls[0][0].where.origin).toBe("regua");

    jest.clearAllMocks();
    findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    count.mockResolvedValue(0);

    await ListarDisparosService({ companyId: 1, origem: "manual" });
    expect(findAndCountAll.mock.calls[0][0].where.origin).toBe("manual");
  });

  it("origem desconhecida é IGNORADA, não repassada", async () => {
    // Repassar deixaria o chamador escolher o valor que entra no where.
    await ListarDisparosService({ companyId: 1, origem: "'; DROP TABLE" as any });

    expect(findAndCountAll.mock.calls[0][0].where.origin).toBeUndefined();
  });

  it("entregue vira booleano, e valor estranho não filtra nada", async () => {
    await ListarDisparosService({ companyId: 1, entregue: "sim" });
    expect(findAndCountAll.mock.calls[0][0].where.delivered).toBe(true);

    jest.clearAllMocks();
    findAndCountAll.mockResolvedValue({ rows: [], count: 0 });
    count.mockResolvedValue(0);

    await ListarDisparosService({ companyId: 1, entregue: "talvez" });
    expect(findAndCountAll.mock.calls[0][0].where.delivered).toBeUndefined();
  });
});

describe("a paginação tem teto e o count é distinto", () => {
  it("respeita o teto de 100 por página", async () => {
    await ListarDisparosService({ companyId: 1, porPagina: 999999 });

    expect(findAndCountAll.mock.calls[0][0].limit).toBe(100);
  });

  it("página abaixo de 1 não vira offset negativo", async () => {
    await ListarDisparosService({ companyId: 1, pagina: -3 });

    expect(findAndCountAll.mock.calls[0][0].offset).toBe(0);
  });

  /*
   * Sem `distinct`, o `count` conta linhas do JOIN e a paginação passa a mentir
   * sobre quantas páginas existem.
   */
  it("pede distinct", async () => {
    await ListarDisparosService({ companyId: 1 });

    expect(findAndCountAll.mock.calls[0][0].distinct).toBe(true);
  });
});

describe("o que a tela recebe", () => {
  it("converte o DECIMAL em número", async () => {
    // "120.00" numa tela que soma daria concatenação, não soma.
    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.disparos[0].lancamento?.valor).toBe(120);
  });

  it("guarda o motivo POR CANAL, não um booleano só", async () => {
    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.disparos[0].canais.email.ok).toBe(true);
    expect(r.disparos[0].canais.sms.motivo).toBe("sem_integracao");
  });

  it("usuário nulo é o caso normal da régua, não um erro", async () => {
    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.disparos[0].usuario).toBeNull();
  });

  it("mostra quem clicou, quando foi à mão", async () => {
    findAndCountAll.mockResolvedValue({
      rows: [disparo({ origin: "manual", user: { id: 3, name: "Ana" } })],
      count: 1
    });

    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.disparos[0].usuario).toEqual({ id: 3, nome: "Ana" });
  });

  it("lançamento apagado não quebra a linha", async () => {
    findAndCountAll.mockResolvedValue({
      rows: [disparo({ financialEntry: null })],
      count: 1
    });

    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.disparos[0].lancamento).toBeNull();
    expect(r.disparos[0].cliente).toBeNull();
  });

  /*
   * O resumo é agregado no BANCO. Somando a página, "3 entregues" descreveria a
   * PÁGINA com cara de total — a divergência que faz um relatório "não bater".
   */
  it("o resumo não sai da página", async () => {
    findAndCountAll.mockResolvedValue({ rows: [disparo()], count: 250 });
    count.mockResolvedValueOnce(250).mockResolvedValueOnce(200);

    const r = await ListarDisparosService({ companyId: 1 });

    expect(r.resumo).toEqual({ total: 250, entregues: 200, falharam: 50 });
  });
});
