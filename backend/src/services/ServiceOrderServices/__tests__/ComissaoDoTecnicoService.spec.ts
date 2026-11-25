jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TechnicianCommissionClosing", () => ({
  __esModule: true,
  default: { create: jest.fn(), findAll: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../database", () => ({
  __esModule: true,
  default: {
    transaction: (fn: any) => fn({ LOCK: { UPDATE: "UPDATE" } })
  }
}));
jest.mock("../../../utils/logger", () => ({ logger: { error: jest.fn() } }));

import ServiceOrder from "../../../models/ServiceOrder";
import Setting from "../../../models/Setting";
import User from "../../../models/User";
import TechnicianCommissionClosing from "../../../models/TechnicianCommissionClosing";
import {
  FecharComissoesService,
  RegistrarComissaoDoTecnicoService
} from "../ComissaoDoTecnicoService";

const SO = ServiceOrder as any;
const US = User as any;
const ST = Setting as any;
const TC = TechnicianCommissionClosing as any;

const fazerOs = (dados: any) => {
  const os: any = {
    id: 1,
    status: "concluido",
    technicianId: 7,
    commissionUserId: null,
    commissionRate: null,
    commissionAmount: null,
    commissionAt: null,
    commissionPaidAt: null,
    closedAt: new Date("2026-11-24T15:00:00Z"),
    totalValue: 300,
    discount: 0,
    items: [{ type: "servico", quantity: 1, unitPrice: 100 }, { type: "peca", quantity: 1, unitPrice: 200 }],
    ...dados
  };
  os.update = jest.fn();
  return os;
};

beforeEach(() => {
  jest.clearAllMocks();
  ST.findAll.mockResolvedValue([]);
});

describe("RegistrarComissaoDoTecnicoService", () => {
  it("grava na conclusão com o % do técnico, sobre a mão de obra", async () => {
    const os = fazerOs({});
    SO.findOne.mockResolvedValue(os);
    US.findOne.mockResolvedValue({ technicianCommissionRate: "10", technicianCommissionBase: null });
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(os.update).toHaveBeenCalledWith(
      expect.objectContaining({
        commissionUserId: 7,
        commissionRate: 10,
        commissionBase: "servico",
        commissionBaseValue: 100,
        commissionAmount: 10,
        commissionAt: os.closedAt
      })
    );
    expect(US.findOne.mock.calls[0][0].where).toEqual({ id: 7, companyId: 3 });
  });

  it("o % congelado não muda; o valor acompanha o total", async () => {
    const os = fazerOs({
      commissionUserId: 7,
      commissionRate: 10,
      commissionBase: "total",
      commissionAmount: 30,
      totalValue: 500
    });
    SO.findOne.mockResolvedValue(os);
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(US.findOne).not.toHaveBeenCalled();
    expect(os.update).toHaveBeenCalledWith(
      expect.objectContaining({ commissionRate: 10, commissionAmount: 50 })
    );
  });

  it("paga, não mexe em nada", async () => {
    const os = fazerOs({ commissionPaidAt: new Date(), commissionAmount: 10 });
    SO.findOne.mockResolvedValue(os);
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(os.update).not.toHaveBeenCalled();
  });

  it("reaberta, a comissão sai", async () => {
    const os = fazerOs({ status: "aprovado", commissionAmount: 10 });
    SO.findOne.mockResolvedValue(os);
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(os.update).toHaveBeenCalledWith(expect.objectContaining({ commissionAmount: null }));
  });

  it("sem % em lugar nenhum, não grava", async () => {
    const os = fazerOs({});
    SO.findOne.mockResolvedValue(os);
    US.findOne.mockResolvedValue({ technicianCommissionRate: null });
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(os.update).not.toHaveBeenCalled();
  });

  it("trocar o técnico refaz com o % do novo", async () => {
    const os = fazerOs({ technicianId: 8, commissionUserId: 7, commissionRate: 10, commissionAmount: 10 });
    SO.findOne.mockResolvedValue(os);
    US.findOne.mockResolvedValue({ technicianCommissionRate: 20 });
    await RegistrarComissaoDoTecnicoService(1, 3);
    expect(os.update).toHaveBeenCalledWith(
      expect.objectContaining({ commissionUserId: 8, commissionRate: 20, commissionAmount: 20 })
    );
  });

  it("nunca lança", async () => {
    SO.findOne.mockRejectedValue(new Error("banco fora"));
    await expect(RegistrarComissaoDoTecnicoService(1, 3)).resolves.toBeUndefined();
  });
});

describe("FecharComissoesService", () => {
  it("cria um fechamento por técnico e paga só o que está em aberto", async () => {
    SO.findAll.mockResolvedValue([
      { id: 1, commissionUserId: 7, commissionAmount: "10.00", commissionBaseValue: "100.00" },
      { id: 2, commissionUserId: 7, commissionAmount: "5.50", commissionBaseValue: "55.00" },
      { id: 3, commissionUserId: 8, commissionAmount: "20.00", commissionBaseValue: "200.00" }
    ]);
    US.findAll.mockResolvedValue([{ id: 7, name: "Ana" }, { id: 8, name: "Beto" }]);
    TC.create.mockImplementation(async (d: any) => ({ id: d.technicianId * 10, ...d }));

    const r = await FecharComissoesService(3, "2026-11-23", "2026-11-29", { id: 1, name: "Admin" });

    expect(r).toHaveLength(2);
    expect(TC.create.mock.calls[0][0]).toMatchObject({
      companyId: 3,
      technicianId: 7,
      technicianName: "Ana",
      ordersCount: 2,
      total: 15.5,
      baseTotal: 155
    });
    const where = SO.findAll.mock.calls[0][0].where;
    expect(where.companyId).toBe(3);
    expect(where.commissionPaidAt).toBeNull();
    expect(SO.update.mock.calls[0][1].where).toMatchObject({ id: [1, 2], commissionPaidAt: null });
  });

  it("período sem nada em aberto é recusado", async () => {
    SO.findAll.mockResolvedValue([]);
    const erro = await FecharComissoesService(3, "2026-11-23", "2026-11-29", { id: 1, name: "A" }).catch(
      e => e
    );
    expect(erro.statusCode).toBe(400);
  });

  it("data fora do formato é recusada antes de consultar", async () => {
    const erro = await FecharComissoesService(3, "23/11/2026", "2026-11-29", { id: 1, name: "A" }).catch(
      e => e
    );
    expect(erro.statusCode).toBe(400);
    expect(SO.findAll).not.toHaveBeenCalled();
  });
});
