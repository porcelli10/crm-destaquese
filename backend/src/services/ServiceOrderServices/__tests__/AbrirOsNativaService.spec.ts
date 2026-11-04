// AbrirOsNativaService — a camada fina que a rota externa POST /api/os/crm usa
// para abrir uma O.S. NATIVA do CRM via agente. Valida a entrada (devolve
// {ok:false, motivo} em vez de lançar), mapeia os campos e delega a criação ao
// CreateServiceOrderService já existente. Aqui testamos a validação e o
// mapeamento; a criação em si tem os testes dela.

jest.mock("../CreateServiceOrderService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../valoresDaOs", () => ({
  __esModule: true,
  linkPublicoDaOs: () => "https://app/os/tok"
}));

import AbrirOsNativaService from "../AbrirOsNativaService";
import CreateServiceOrderService from "../CreateServiceOrderService";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 1;

const OS_CRIADA = {
  number: 42,
  status: "aberto",
  totalValue: 250,
  publicToken: "tok"
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(CreateServiceOrderService).mockResolvedValue(OS_CRIADA);
});

const base = {
  companyId: EMPRESA,
  telefone: "11999998888",
  nome: "João",
  equipamento: "iPhone 12",
  defeito: "Tela quebrada"
};

describe("AbrirOsNativaService", () => {
  it("entrada válida: cria a O.S. e devolve {ok, numero, status, link, valorTotal}", async () => {
    const r = await AbrirOsNativaService({ ...base, valor: 250 });

    expect(CreateServiceOrderService).toHaveBeenCalledTimes(1);
    const arg = mock(CreateServiceOrderService).mock.calls[0][0];
    expect(arg.companyId).toBe(EMPRESA);
    expect(arg.customerName).toBe("João");
    expect(arg.reportedIssue).toBe("Tela quebrada");
    expect(arg.equipmentType).toBe("iPhone 12");
    expect(arg.status).toBe("aberto");
    // valor vira 1 item de serviço
    expect(arg.items).toEqual([
      { description: "Tela quebrada", type: "servico", quantity: 1, unitPrice: 250 }
    ]);

    expect(r).toMatchObject({ ok: true, numero: 42, status: "Aberto", valorTotal: 250 });
    expect(r.link).toBe("https://app/os/tok");
  });

  it("sem valor: cria sem itens", async () => {
    await AbrirOsNativaService(base);
    expect(mock(CreateServiceOrderService).mock.calls[0][0].items).toEqual([]);
  });

  it("sem nome → sem_nome, não cria", async () => {
    const r = await AbrirOsNativaService({ ...base, nome: "" });
    expect(r).toMatchObject({ ok: false, motivo: "sem_nome" });
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("sem defeito → sem_defeito", async () => {
    const r = await AbrirOsNativaService({ ...base, defeito: "" });
    expect(r).toMatchObject({ ok: false, motivo: "sem_defeito" });
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("sem equipamento/marca/modelo → sem_aparelho", async () => {
    const r = await AbrirOsNativaService({ ...base, equipamento: "" });
    expect(r).toMatchObject({ ok: false, motivo: "sem_aparelho" });
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("telefone inválido → telefone_invalido", async () => {
    const r = await AbrirOsNativaService({ ...base, telefone: "123" });
    expect(r).toMatchObject({ ok: false, motivo: "telefone_invalido" });
    expect(CreateServiceOrderService).not.toHaveBeenCalled();
  });

  it("falha na criação → falhou (não vaza exceção)", async () => {
    mock(CreateServiceOrderService).mockRejectedValue(new Error("boom"));
    const r = await AbrirOsNativaService({ ...base, valor: 100 });
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("falhou");
  });
});
