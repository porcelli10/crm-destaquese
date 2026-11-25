jest.mock("../../../models/FinancialEntry", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

import CreateReceivableFromServiceOrderService from "../CreateReceivableFromServiceOrderService";
import FinancialEntry from "../../../models/FinancialEntry";
import Setting from "../../../models/Setting";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 4;

const os = (extra: any = {}) => ({
  id: 30,
  number: 12,
  companyId: COMPANY,
  customerName: "Maria",
  totalValue: 350,
  paymentMethod: "PIX",
  contactId: 9,
  ...extra
});

const hoje = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue(null); // sem config = padrão "concluido"
  mock(FinancialEntry.findOne).mockResolvedValue(null);
  mock(FinancialEntry.create).mockImplementation(async (d: any) => ({ ...d }));
});

describe("O.S. concluída entra no Caixa", () => {
  it("lança JÁ RECEBIDO — o valor sobe em 'Recebido', não em 'A receber'", async () => {
    /*
     * É a regra pedida em 2026-08-13: no balcão o cliente retira e paga no
     * mesmo ato. `paidAt` preenchido é o que faz o cartão "Recebido" e o DRE
     * em regime de caixa enxergarem o dinheiro.
     */
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    const criado = mock(FinancialEntry.create).mock.calls[0][0];
    expect(criado.paidAt).toBe(hoje());
    expect(criado.type).toBe("receita");
    expect(criado.amount).toBe(350);
  });

  it("vencimento e pagamento no mesmo dia", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    const criado = mock(FinancialEntry.create).mock.calls[0][0];
    expect(criado.dueDate).toBe(criado.paidAt);
  });

  it("leva a forma de pagamento da O.S.", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(mock(FinancialEntry.create).mock.calls[0][0].paymentMethod).toBe("PIX");
  });

  it("amarra o lançamento à O.S. — é o que impede a segunda cobrança", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(mock(FinancialEntry.create).mock.calls[0][0].serviceOrderId).toBe(30);
  });
});

describe("quando NÃO lança", () => {
  it("status diferente do configurado", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "aprovado"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
  });

  it("desligado com 'off'", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "off" });

    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
  });

  it("valor zero não vira lançamento", async () => {
    // Um recebimento de R$ 0 no extrato é uma linha que ninguém sabe o que é.
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os({ totalValue: 0 }) as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
  });

  it("O.S. que já tem lançamento PAGO não gera outro", async () => {
    // Mover o card para frente e para trás cobraria o cliente duas vezes.
    const existente = { id: 1, paidAt: "2026-08-10", update: jest.fn() };
    mock(FinancialEntry.findOne).mockResolvedValue(existente);

    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
    expect(existente.update).not.toHaveBeenCalled();
  });
});

describe("lançamento que já existe EM ABERTO", () => {
  /*
   * O caso que apareceu em produção: os lançamentos criados pela regra antiga
   * ficaram em aberto, e reconcluir a O.S. não fazia nada — em silêncio,
   * porque o serviço só verificava se existia.
   */
  it("dá baixa em vez de criar outro", async () => {
    const existente = {
      id: 1,
      amount: 1300,
      paidAt: null,
      paymentMethod: null,
      update: jest.fn()
    };
    mock(FinancialEntry.findOne).mockResolvedValue(existente);

    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
    expect(existente.update).toHaveBeenCalledWith(
      expect.objectContaining({ paidAt: hoje() })
    );
  });

  it("NÃO mexe no valor — pode ter sido ajustado à mão no Caixa", async () => {
    const existente = { id: 1, amount: 999, paidAt: null, paymentMethod: "Dinheiro", update: jest.fn() };
    mock(FinancialEntry.findOne).mockResolvedValue(existente);

    await CreateReceivableFromServiceOrderService({
      serviceOrder: os({ totalValue: 350 }) as any,
      companyId: COMPANY,
      status: "concluido"
    });

    const payload = existente.update.mock.calls[0][0];
    expect(payload.amount).toBeUndefined();
    // Forma de pagamento já preenchida também não é sobrescrita.
    expect(payload.paymentMethod).toBeUndefined();
  });

  it("preenche a forma de pagamento se ela estiver vazia", async () => {
    const existente = { id: 1, amount: 350, paidAt: null, paymentMethod: null, update: jest.fn() };
    mock(FinancialEntry.findOne).mockResolvedValue(existente);

    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(existente.update.mock.calls[0][0].paymentMethod).toBe("PIX");
  });
});

describe("nunca derruba a mudança de status", () => {
  it("erro ao gravar é engolido e logado", async () => {
    mock(FinancialEntry.create).mockRejectedValue(new Error("banco caiu"));

    await expect(
      CreateReceivableFromServiceOrderService({
        serviceOrder: os() as any,
        companyId: COMPANY,
        status: "concluido"
      })
    ).resolves.toBeUndefined();
  });
});

describe("isolamento entre empresas", () => {
  it("a busca por lançamento existente inclui a empresa", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os() as any,
      companyId: COMPANY,
      status: "concluido"
    });

    expect(mock(FinancialEntry.findOne).mock.calls[0][0].where).toEqual({
      companyId: COMPANY,
      serviceOrderId: 30
    });
  });
});

describe("dia do recebimento (2026-11-25)", () => {
  it("usa a data de saída da O.S., no calendário do Brasil", async () => {
    // 11/11 às 21:51 no Brasil = 12/11 00:51 em UTC: tem de ficar no dia 11.
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os({ closedAt: "2026-11-12T00:51:00Z" }) as any,
      companyId: COMPANY,
      status: "concluido"
    });
    const criado = mock(FinancialEntry.create).mock.calls[0][0];
    expect(criado.paidAt).toBe("2026-11-11");
    expect(criado.dueDate).toBe("2026-11-11");
  });

  it("sem data de saída, vale hoje", async () => {
    await CreateReceivableFromServiceOrderService({
      serviceOrder: os({ closedAt: null }) as any,
      companyId: COMPANY,
      status: "concluido"
    });
    expect(mock(FinancialEntry.create).mock.calls[0][0].paidAt).toBe(hoje());
  });
});
